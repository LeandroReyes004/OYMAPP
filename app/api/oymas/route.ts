import { NextRequest, NextResponse } from "next/server";
import * as cheerio from "cheerio";
import { getMockOymasData } from "@/lib/mockData";
import { getSyncedOymasData, sanitizeSyncToken, setSyncedOymasData } from "@/lib/sessionStore";
import type {
  AcademicSummary,
  AnnouncementItem,
  AssignmentItem,
  ConferenceItem,
  CourseItem,
  DayKey,
  FinancialItem,
  FinancialSummary,
  GradeItem,
  NavLinkCategory,
  OymasApiResponse,
  OymasDashboardData,
  OymasRequestBody,
  PendingCourseItem,
  PortalLink,
} from "@/types/oymas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const OYMAS_PROFILE_URL = "https://lms2.oymas.edu.do/profile.php";
const OYMAS_REFERER = "https://inicio.oymas.edu.do/";
const DEFAULT_USER_AGENT =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

function buildCorsHeaders(request: NextRequest): HeadersInit {
  const origin = request.headers.get("origin") ?? "";
  const isAllowed =
    origin.startsWith("chrome-extension://") ||
    origin.startsWith("http://localhost:") ||
    origin.startsWith("http://127.0.0.1:") ||
    origin.startsWith("http://192.168.") ||
    origin.startsWith("http://100.") ||
    origin.endsWith(".vercel.app") ||
    origin === request.nextUrl.origin;

  return {
    "Access-Control-Allow-Origin": isAllowed && origin ? origin : "*",
    "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, X-Sync-Token",
  };
}

function resolveRequestToken(request: NextRequest, bodyToken?: string): string {
  const fromQuery = request.nextUrl.searchParams.get("token");
  const fromHeader = request.headers.get("x-sync-token");
  return sanitizeSyncToken(bodyToken || fromHeader || fromQuery);
}

function resolveCanonicalSyncId(matricula: string | undefined, fallbackToken: string): string {
  if (matricula && /^\d{2}-[a-z]{3,5}-\d-\d{3,4}$/i.test(matricula.trim())) {
    return sanitizeSyncToken(matricula);
  }
  return fallbackToken;
}

function normalizeWhitespace(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

const LOWERCASE_WORDS = new Set([
  "a",
  "de",
  "del",
  "el",
  "en",
  "la",
  "las",
  "los",
  "para",
  "por",
  "y",
  "e",
  "o",
  "u",
  "con",
]);

const UPPERCASE_ACRONYMS = new Set([
  "i",
  "ii",
  "iii",
  "iv",
  "v",
  "vi",
  "vii",
  "viii",
  "ix",
  "x",
  "ip",
  "ti",
  "sql",
  "web",
  "ia",
  "o&m",
]);

function toCleanName(raw: string): string {
  const clean = normalizeWhitespace(raw);
  if (!clean) return clean;
  // Convert ALL CAPS names/titles into clean Spanish Title Case preserving Roman numerals & tech acronyms
  if (clean === clean.toUpperCase() && /[A-ZÁÉÍÓÚÑ]/.test(clean)) {
    return clean
      .toLowerCase()
      .split(" ")
      .map((word, index) => {
        if (!word) return "";
        if (UPPERCASE_ACRONYMS.has(word)) return word.toUpperCase();
        if (index > 0 && LOWERCASE_WORDS.has(word)) return word;
        return word[0].toUpperCase() + word.slice(1);
      })
      .join(" ");
  }
  return clean;
}

function extractDaysFromText(text: string): DayKey[] {
  const lower = text.toLowerCase();
  const days: DayKey[] = [];
  if (/\b(lun|lunes)\b/.test(lower)) days.push("Lun");
  if (/\b(mar|martes)\b/.test(lower)) days.push("Mar");
  if (/\b(mi[eé]|mi[eé]rcoles)\b/.test(lower)) days.push("Mie");
  if (/\b(jue|jueves)\b/.test(lower)) days.push("Jue");
  if (/\b(vie|viernes)\b/.test(lower)) days.push("Vie");
  if (/\b(s[aá]b|s[aá]bado)\b/.test(lower)) days.push("Sab");
  return days;
}

function extractTimeRange(text: string): { startTime: string; endTime: string } {
  const matches = text.match(/\b\d{1,2}:\d{2}(?:\s*(?:am|pm))?\b/gi);
  if (!matches || matches.length === 0) {
    return { startTime: "--:--", endTime: "--:--" };
  }
  const to24h = (t: string): string => {
    const m = t.trim().match(/^(\d{1,2}):(\d{2})\s*(am|pm)?$/i);
    if (!m) return t;
    let h = Number.parseInt(m[1], 10);
    const min = m[2];
    const ampm = m[3]?.toLowerCase();
    if (ampm === "pm" && h < 12) h += 12;
    if (ampm === "am" && h === 12) h = 0;
    return `${String(h).padStart(2, "0")}:${min}`;
  };
  return {
    startTime: to24h(matches[0]),
    endTime: matches[1] ? to24h(matches[1]) : "--:--",
  };
}

function sanitizeCookie(raw: string): string {
  return raw
    .replace(/^\s*cookie\s*:\s*/i, "")
    .replace(/[\r\n]+/g, "; ")
    .trim();
}

function categorizeLink(text: string, href: string): NavLinkCategory {
  const haystack = `${text} ${href}`.toLowerCase();

  if (/horario|schedule|clase|calendario|secci[oó]n/.test(haystack)) {
    return "horario";
  }
  if (/calificaci|nota|r[eé]cord|record|historial|pensum|grade|[ií]ndice/.test(haystack)) {
    return "calificaciones";
  }
  if (/pago|finanz|cuenta|balance|cuota|caja|factura|estado_cuenta/.test(haystack)) {
    return "pagos";
  }
  if (/aula|curso|materia|virtual|campus|lms|asignatura|moodle/.test(haystack)) {
    return "aulas";
  }
  if (/perfil|profile|cuenta|usuario|datos|clave|password|pass/.test(haystack)) {
    return "perfil";
  }
  if (/selecci[oó]n|inscrip|reinscrip|solicitud|servicio|certific|documento/.test(haystack)) {
    return "servicios";
  }
  return "otro";
}

function inferCareerFromMatricula(matricula: string): string | undefined {
  const match = matricula.trim().toLowerCase().match(/^\d{2}-([a-z]{3,5})-\d-\d{3,4}$/);
  if (!match) return undefined;
  const code = match[1];

  // Official Dominican O&M matrícula career prefixes (e.g. sisn/eism -> Ingeniería en Sistemas)
  if (/^(sis|eism|ism|sisc|isw)/.test(code)) return "Ingeniería en Sistemas y Computación";
  if (/^(sof|esof)/.test(code)) return "Ingeniería de Software";
  if (/^(ind|eind|einm)/.test(code)) return "Ingeniería Industrial";
  if (/^(civ|eciv|ecim)/.test(code)) return "Ingeniería Civil";
  if (/^(ele|eele)/.test(code)) return "Ingeniería Electrónica";
  if (/^(arq|earq)/.test(code)) return "Arquitectura";
  if (/^(der|eder|ld)/.test(code)) return "Licenciatura en Derecho";
  if (/^(con|ctr|econ|cnt)/.test(code)) return "Licenciatura en Contabilidad";
  if (/^(adm|eadm)/.test(code)) return "Administración de Empresas";
  if (/^(tur|etur|hot)/.test(code)) return "Administración de Empresas Turísticas";
  if (/^(mer|mkt|emer)/.test(code)) return "Licenciatura en Mercadotecnia";
  if (/^(psi|epsi)/.test(code)) return "Licenciatura en Psicología";
  if (/^(edu|eedu)/.test(code)) return "Licenciatura en Educación";
  if (/^(com|ecom)/.test(code)) return "Comunicación Social";
  if (/^(dis|dig|graf)/.test(code)) return "Diseño Gráfico";
  if (/^(med|emed)/.test(code)) return "Doctor en Medicina";
  if (/^(enf|eenf)/.test(code)) return "Licenciatura en Enfermería";
  if (/^(odo|eodo)/.test(code)) return "Odontología";

  return undefined;
}

function getInitials(fullName: string): string {
  const parts = fullName
    .split(/\s+/)
    .filter((p) => p.length > 0 && !/^(ing|lic|dr|msc)\.?$/i.test(p));
  if (parts.length === 0) return "OM";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
}

function isCloudflareOrLoginChallenge(html: string, title: string): boolean {
  const lowerTitle = title.toLowerCase();
  const lowerHtml = html.toLowerCase();

  if (
    lowerTitle.includes("just a moment") ||
    lowerTitle.includes("attention required") ||
    lowerHtml.includes("cf-browser-verification") ||
    lowerHtml.includes("__cf_chl_opt")
  ) {
    return true;
  }

  return false;
}

function parseProfileHtml(
  html: string,
  httpStatus: number,
  sourceUrl: string = OYMAS_PROFILE_URL
): OymasDashboardData {
  const $ = cheerio.load(html);
  const pageTitle = normalizeWhitespace($("title").first().text()) || "O&MAS Portal";
  const warnings: string[] = [];

  // 1. Extract internal navigation & all meaningful links
  const seenHrefs = new Set<string>();
  const portalLinks: PortalLink[] = [];

  const linkSelectors = [
    "nav a[href]",
    "aside a[href]",
    ".sidebar a[href]",
    ".sidenav a[href]",
    ".navbar a[href]",
    ".menu a[href]",
    "header a[href]",
    "a[href]",
  ];

  for (const selector of linkSelectors) {
    $(selector).each((_, element) => {
      const rawHref = ($(element).attr("href") ?? "").trim();
      if (
        !rawHref ||
        rawHref === "#" ||
        rawHref.startsWith("javascript:") ||
        rawHref.startsWith("mailto:") ||
        rawHref.startsWith("tel:")
      ) {
        return;
      }

      let resolvedUrl = rawHref;
      try {
        resolvedUrl = new URL(rawHref, sourceUrl).toString();
      } catch {
        // Keep rawHref if URL constructor cannot resolve it
      }

      const dedupeKey = resolvedUrl.toLowerCase();
      if (seenHrefs.has(dedupeKey)) return;
      seenHrefs.add(dedupeKey);

      const rawText =
        normalizeWhitespace($(element).text()) ||
        normalizeWhitespace($(element).attr("title") ?? "") ||
        normalizeWhitespace($(element).attr("aria-label") ?? "") ||
        rawHref;

      const isPhp = /\.php(\?|$|#)/i.test(rawHref) || /\.php(\?|$|#)/i.test(resolvedUrl);

      portalLinks.push({
        text: rawText,
        href: rawHref,
        resolvedUrl,
        isPhp,
        category: categorizeLink(rawText, rawHref),
      });
    });
  }

  // Sort .php links first so technical mapping highlights real endpoints immediately
  portalLinks.sort((a, b) => Number(b.isPhp) - Number(a.isPhp));

  // 2. Extract structured key-value fields AND course tables
  const detectedFields: Record<string, string> = {};
  const courses: CourseItem[] = [];
  const accents: CourseItem["accent"][] = ["blue", "indigo", "emerald", "violet", "amber", "rose"];

  const recordField = (rawKey: string, rawVal: string) => {
    const key = normalizeWhitespace(rawKey).replace(/:$/, "");
    const val = normalizeWhitespace(rawVal);
    if (!key || !val || key.length > 60 || val.length > 180) return;
    if (key.toLowerCase() === val.toLowerCase()) return;
    // Skip row index counters from data tables (e.g. "1", "2", "#.")
    if (/^(#\.?|no\.?|\d+)$/i.test(key)) return;
    if (Object.keys(detectedFields).length < 40 && !detectedFields[key]) {
      detectedFields[key] = val;
    }
  };

  let tableIndex = 0;
  $("table").each((_, tableEl) => {
    tableIndex += 1;
    const rows = $(tableEl).find("tr").toArray();
    if (rows.length === 0) return;

    const firstRowCells = $(rows[0])
      .find("th, td")
      .map((__, c) => normalizeWhitespace($(c).text()))
      .get();

    const looksLikeCourseTable =
      firstRowCells.length >= 3 &&
      firstRowCells.some((h) => /c[oó]digo|clave|asignatura|materia|curso|secci[oó]n/i.test(h));

    if (looksLikeCourseTable) {
      detectedFields[`Tabla ${tableIndex} cols`] = firstRowCells.join(" | ");

      const colIdx = (pattern: RegExp): number =>
        firstRowCells.findIndex((h) => pattern.test(h));

      const idxCode = colIdx(/c[oó]digo|clave/i);
      const idxName = colIdx(/asignatura|materia|curso|descripci[oó]n|nombre/i);
      const idxSection = colIdx(/secci[oó]n|sec\.?|grupo/i);
      const idxCredits = colIdx(/cr[eé]d|cr\.?/i);
      const idxSchedule = colIdx(/horario|d[ií]a|hora/i);
      const idxRoom = colIdx(/aula|sal[oó]n|edificio|lugar/i);
      const idxProf = colIdx(/profesor|docente|maestro|facilitador/i);
      const idxMod = colIdx(/modalidad|tipo/i);

      rows.slice(1).forEach((row, rIdx) => {
        const cells = $(row)
          .find("td, th")
          .map((__, c) => normalizeWhitespace($(c).text()))
          .get();

        if (cells.length < 2) return;

        const code =
          (idxCode >= 0 ? cells[idxCode] : "") ||
          cells.find((c) => /^[A-Z0-9-]{4,12}$/.test(c)) ||
          `MAT-${rIdx + 1}`;

        // Pick best name cell if header wasn't explicitly matched
        const fallbackName =
          cells.find(
            (c, i) =>
              i !== idxCode &&
              !/^\d+$/.test(c) &&
              c.length >= 4 &&
              c !== code
          ) || "";
        const name = (idxName >= 0 ? cells[idxName] : "") || fallbackName;
        if (!name) return;

        const section = idxSection >= 0 && cells[idxSection] ? cells[idxSection] : "Activa";
        const creditsParsed =
          idxCredits >= 0 ? Number.parseInt(cells[idxCredits], 10) : NaN;
        const credits = Number.isFinite(creditsParsed) && creditsParsed > 0 ? creditsParsed : 3;

        const schedule =
          (idxSchedule >= 0 ? cells[idxSchedule] : "") || "";
        const room =
          (idxRoom >= 0 ? cells[idxRoom] : "") || "";
        const professor =
          (idxProf >= 0 ? cells[idxProf] : "") || "Docente O&M";

        const modText = `${idxMod >= 0 ? cells[idxMod] : ""} ${room} ${schedule}`.toLowerCase();
        const modality: CourseItem["modality"] = modText.includes("virtual")
          ? "Virtual"
          : modText.includes("semi")
            ? "Semipresencial"
            : "Presencial";

        const days = extractDaysFromText(schedule);
        const { startTime, endTime } = extractTimeRange(schedule);

        courses.push({
          id: `${code.toLowerCase()}-${rIdx}`,
          code,
          name: toCleanName(name),
          section: /^sec/i.test(section) ? section : `Sec. ${section}`,
          credits,
          room,
          schedule,
          days,
          startTime,
          endTime,
          professor: toCleanName(professor),
          modality,
          accent: accents[courses.length % accents.length],
        });
      });
      return;
    }

    // Standard 2-column key-value profile table
    rows.forEach((row) => {
      const cells = $(row).find("th, td");
      if (cells.length === 2) {
        recordField($(cells[0]).text(), $(cells[1]).text());
      }
    });
  });

  // 2b. Specifically inspect Bootstrap profile tabs (#pills-campaign = Datos Universitarios, #pills-packages = Datos Personales)
  const extractBootstrapPane = (selector: string, paneLabel: string) => {
    const pane = $(selector);
    if (!pane.length) return;

    pane.find(".form-group, .mb-3, .row, .card-body > div").each((_, block) => {
      const labelEl = $(block).find("label, strong, b, h6, h5, .text-muted").first();
      const inputEl = $(block).find("input, select, textarea").first();
      if (labelEl.length && inputEl.length) {
        const val = String(inputEl.val() ?? inputEl.attr("value") ?? inputEl.attr("placeholder") ?? "");
        recordField(labelEl.text(), val);
        return;
      }

      const children = $(block).children("div, p, span, h5, h6, strong");
      if (children.length === 2) {
        recordField($(children[0]).text(), $(children[1]).text());
      }
    });

    // Also inspect any remaining inputs with name/placeholder/id inside the pane
    pane.find("input[value], input[placeholder]").each((_, inp) => {
      const key =
        $(inp).prev("label").text() ||
        $(inp).closest(".form-group, .mb-3, div").find("label").first().text() ||
        $(inp).attr("name") ||
        $(inp).attr("id") ||
        "";
      const val = String($(inp).val() ?? $(inp).attr("value") ?? "");
      if (key && val) {
        recordField(key, val);
      }
    });

    const snippet = normalizeWhitespace(pane.text()).slice(0, 180);
    if (snippet && !detectedFields[paneLabel]) {
      detectedFields[paneLabel] = snippet;
    }
  };

  extractBootstrapPane("#pills-campaign", "Datos Universitarios (raw)");
  extractBootstrapPane("#pills-packages", "Datos Personales (raw)");

  $("dl").each((_, dl) => {
    $(dl)
      .find("dt")
      .each((__, dt) => {
        const dd = $(dt).next("dd");
        if (dd.length) {
          recordField($(dt).text(), dd.text());
        }
      });
  });

  $("label").each((_, label) => {
    const forId = $(label).attr("for");
    let value = "";
    if (forId) {
      const target = $(`#${forId.replace(/([^\w-])/g, "\\$1")}`);
      value = String(target.val() ?? target.text() ?? "");
    } else {
      const siblingInput = $(label).next("input, select, textarea, p, span, div");
      value = String(siblingInput.val() ?? siblingInput.text() ?? "");
    }
    if (value) {
      recordField($(label).text(), value);
    }
  });

  $("li, p, .list-group-item").each((_, el) => {
    const text = normalizeWhitespace($(el).text());
    const match = text.match(/^([A-Za-zÁÉÍÓÚÑáéíóúñ\s/.-]{3,35}):\s*(.{2,120})$/);
    if (match) {
      recordField(match[1], match[2]);
    }
  });

  const bodyText = normalizeWhitespace($("body").text());

  const findField = (patterns: RegExp[]): string | undefined => {
    for (const [k, v] of Object.entries(detectedFields)) {
      if (patterns.some((p) => p.test(k))) {
        return v;
      }
    }
    return undefined;
  };

  // Match O&M matrícula format (e.g., 23-sisn-8-004, 21-EISM-1-045)
  const matriculaRegex = /\b\d{2}-[a-z]{3,5}-\d-\d{3,4}\b/i;
  const matricula =
    findField([/matr[ií]cula/i, /id\s*estudiante/i, /c[oó]digo/i]) ||
    bodyText.match(matriculaRegex)?.[0] ||
    "No detectada en DOM";

  const headingCandidate = normalizeWhitespace(
    $(
      ".profile-username, .user-name, .student-name, [class*='nombre'], h1, h2, h3"
    )
      .filter((_, el) => {
        const t = normalizeWhitespace($(el).text());
        return (
          t.length >= 4 &&
          t.length <= 70 &&
          !/perfil|portal|oymas|o&m|inicio|bienvenido|men[uú]|asignaturas|horario|relaci[oó]n|estado de cuenta|deudas|anuncios|foro|recursos|soporte|configuraci[oó]n|preguntas/i.test(
            t
          )
        );
      })
      .first()
      .text()
  );

  const nombres = findField([/^nombres?$/i]);
  const apellidos = findField([/^apellidos?$/i]);
  const combinedFullName = [nombres, apellidos].filter(Boolean).join(" ").trim();

  const rawFullName =
    combinedFullName ||
    findField([/^nombre/i, /estudiante/i, /alumno/i]) ||
    headingCandidate ||
    "Estudiante O&M";
  const fullName = toCleanName(rawFullName);

  const careerCandidate = findField([/carrera/i, /programa/i, /facultad/i, /escuela/i]);
  const univRaw = detectedFields["Datos Universitarios (raw)"] ?? "";
  const careerFromUniv = univRaw.match(
    /(Ingenier[ií]a\s+[A-Za-zÁÉÍÓÚÑáéíóúñ\s]{3,55}|Licenciatura\s+[A-Za-zÁÉÍÓÚÑáéíóúñ\s]{3,55}|Arquitectura|Derecho|Contabilidad|Administraci[oó]n\s+[A-Za-zÁÉÍÓÚÑáéíóúñ\s]{3,40})/i
  )?.[1];
  const careerFromMatricula = inferCareerFromMatricula(matricula);

  const career =
    careerCandidate && !/distinguidos|aviso|atenci[oó]n|estudiantes que/i.test(careerCandidate)
      ? toCleanName(careerCandidate)
      : careerFromUniv
        ? toCleanName(careerFromUniv)
        : careerFromMatricula ?? "Universidad Dominicana O&M";

  const campusCandidate = findField([/recinto/i, /sede/i, /extensi[oó]n/i, /campus/i]);
  const campus = campusCandidate ? toCleanName(campusCandidate) : "Universidad Dominicana O&M";

  const termCandidate = findField([/cuatrimestre/i, /per[ií]odo/i, /ciclo/i, /t[eé]rmino/i]);
  const term = termCandidate ? toCleanName(termCandidate) : "Período Actual (En vivo)";

  const email =
    findField([/correo/i, /e-?mail/i]) ||
    bodyText.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i)?.[0];

  const gpaRaw =
    findField([/[ií]ndice/i, /promedio/i, /gpa/i]) ||
    bodyText.match(/[ií]ndice[^0-9]{0,20}(\d\.\d{1,2})/i)?.[1];
  const parsedGpa = gpaRaw ? Number.parseFloat(gpaRaw.replace(",", ".")) : NaN;
  const gpa = Number.isFinite(parsedGpa) && parsedGpa > 0 && parsedGpa <= 4 ? parsedGpa : 0;

  if (matricula === "No detectada en DOM") {
    warnings.push(
      "No se encontró el patrón de matrícula automáticamente en profile.php; revisa los campos detectados en el panel de Mapeo Técnico."
    );
  }
  if (portalLinks.filter((l) => l.isPhp).length === 0) {
    warnings.push(
      "No se detectaron enlaces .php directos en profile.php; es posible que la navegación se cargue mediante scripts o formularios."
    );
  }
  warnings.push(
    "Conexión en vivo completada sobre profile.php. Usa el panel de Mapeo Técnico para elegir los siguientes endpoints (.php) de horario, notas y pagos."
  );

  const firstName = fullName.split(/\s+/)[0] || "Estudiante";
  const phpLinksCount = portalLinks.filter((l) => l.isPhp).length;

  return {
    mode: "live",
    student: {
      fullName,
      firstName,
      matricula,
      career,
      campus,
      term,
      status: "Sesión Activa · En vivo",
      email,
      avatarInitials: getInitials(fullName),
    },
    academic: {
      gpa,
      maxGpa: 4.0,
      termAverage: gpa > 0 ? Math.round((gpa / 4) * 1000) / 10 : 0,
      creditsCompleted: 0,
      creditsTotal: 204,
      honorsLabel: gpa >= 3.8 ? "Summa Cum Laude" : gpa >= 3.5 ? "Magna Cum Laude" : "En progreso",
    },
    financial: {
      status: "al_dia",
      statusLabel: "Consultar pagos",
      balanceDop: 0,
      nextDueDate: "Sincroniza Estado de Cuenta",
    },
    nextClass: null,
    courses,
    grades: [],
    portalLinks,
    debug: {
      sourceUrl,
      httpStatus,
      pageTitle,
      fetchedAt: new Date().toISOString(),
      htmlLength: html.length,
      phpLinksCount,
      totalLinksCount: portalLinks.length,
      syncedPages: [sourceUrl.replace(/^https?:\/\/[^/]+/, "") || "/profile.php"],
      detectedFields,
      warnings,
    },
  };
}

function parseDopAmount(raw: string): number {
  const cleaned = raw.replace(/[^\d.,]/g, "").replace(/,/g, "");
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : 0;
}

function getHonorsLabel(gpa: number, lastLevel?: string): string {
  if (gpa >= 3.8) return "Summa Cum Laude";
  if (gpa >= 3.5) return "Magna Cum Laude";
  if (gpa >= 3.2) return "Cum Laude";
  if (lastLevel) return `Nivel ${lastLevel} cursado`;
  return gpa > 0 ? "Índice Activo" : "En progreso";
}

function parseGradesPageHtml(html: string): {
  academic: Partial<AcademicSummary>;
  grades: GradeItem[];
  pendingCourses: PendingCourseItem[];
  detected: Record<string, string>;
} {
  const $ = cheerio.load(html);
  const text = normalizeWhitespace($("body").text());
  const detected: Record<string, string> = {};

  const creditsMatch = text.match(/Cr[eé]ditos\s+Aprobados\s*[:\-]?\s*(\d{1,3})/i);
  const gpaMatch = text.match(/[IÍ]ndice\s+Acumulado\s*[:\-]?\s*(\d[.,]\d{1,2})/i);
  const levelMatch = text.match(/[UÚ]ltimo\s+nivel\s+cursado\s*[:\-]?\s*(\d{1,2})/i);

  const creditsCompleted = creditsMatch ? Number.parseInt(creditsMatch[1], 10) : 0;
  const gpa = gpaMatch ? Number.parseFloat(gpaMatch[1].replace(",", ".")) : 0;
  const lastLevel = levelMatch?.[1];

  if (creditsCompleted > 0) detected["Créditos Aprobados"] = String(creditsCompleted);
  if (gpa > 0) detected["Índice Acumulado"] = gpa.toFixed(2);
  if (lastLevel) detected["Último nivel cursado"] = lastLevel;

  const grades: GradeItem[] = [];
  const seenKeys = new Set<string>();
  let currentTermGroup = "";

  $("table").each((_, tableEl) => {
    const rows = $(tableEl).find("tr").toArray();
    if (rows.length < 2) return;

    // Identify if this table contains graded courses (Código | Asignaturas | Créditos | Sección | Periodo | CF)
    let headerIdx = -1;
    let headers: string[] = [];

    for (let i = 0; i < Math.min(rows.length, 4); i++) {
      const cells = $(rows[i])
        .find("th, td")
        .map((__, c) => normalizeWhitespace($(c).text()))
        .get();
      if (cells.length === 1 && /cuatrimestre|semestre|nivel/i.test(cells[0])) {
        currentTermGroup = toCleanName(cells[0]);
      }
      if (
        cells.length >= 5 &&
        cells.some((c) => /c[oó]digo/i.test(c)) &&
        cells.some((c) => /asignatura|materia/i.test(c))
      ) {
        headerIdx = i;
        headers = cells;
        break;
      }
    }

    if (headerIdx < 0) return;

    const findCol = (re: RegExp) => headers.findIndex((h) => re.test(h));
    const idxCode = findCol(/c[oó]digo/i);
    const idxName = findCol(/asignatura|materia/i);
    const idxCredits = findCol(/cr[eé]d/i);
    const idxSection = findCol(/secci[oó]n/i);
    const idxPeriod = findCol(/per[ií]odo/i);
    const idxCf = findCol(/^cf$|calificaci[oó]n|nota|literal/i);

    for (let r = headerIdx + 1; r < rows.length; r++) {
      const cells = $(rows[r])
        .find("td, th")
        .map((__, c) => normalizeWhitespace($(c).text()))
        .get();

      if (cells.length === 1 && /cuatrimestre|semestre|nivel/i.test(cells[0])) {
        currentTermGroup = toCleanName(cells[0]);
        continue;
      }
      if (cells.length < 5) continue;
      if (cells.some((c) => /[ií]ndice\s+del\s+cuatrimestre/i.test(c))) continue;
      if (cells[0] && /c[oó]digo/i.test(cells[0])) continue;

      const courseCode = (idxCode >= 0 ? cells[idxCode] : cells[0]) || "";
      const courseNameRaw = (idxName >= 0 ? cells[idxName] : cells[1]) || "";
      if (!courseCode || !courseNameRaw || !/^[A-Z0-9-]{4,12}$/i.test(courseCode)) continue;

      const credits =
        idxCredits >= 0 ? Number.parseInt(cells[idxCredits], 10) || 0 : 0;
      const section = idxSection >= 0 ? cells[idxSection] : undefined;
      const period = idxPeriod >= 0 ? cells[idxPeriod] : undefined;
      const literalRaw = (idxCf >= 0 ? cells[idxCf] : cells[cells.length - 1]) || "En curso";
      const literal = literalRaw.toUpperCase();

      const dedupeKey = `${courseCode}-${period ?? ""}-${literal}`;
      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const isPassing = /^(A|B|C|D|EXO|CON|P)$/i.test(literal);
      const isFailing = /^(F|FI|FN|R|RET)$/i.test(literal);

      grades.push({
        courseCode,
        courseName: toCleanName(courseNameRaw),
        credits,
        section,
        period,
        termGroup: currentTermGroup || undefined,
        parcial1: null,
        practicas: null,
        examenFinal: null,
        total: null,
        literal: literal || "En curso",
        status: isPassing ? "aprobada" : isFailing ? "pendiente" : "en_curso",
      });
    }
  });

  // Also extract "Asignaturas sin cursar" (2-column sidebar table: Asignatura | Crs)
  const pendingCourses: PendingCourseItem[] = [];
  const seenPending = new Set<string>();

  $("table").each((_, tableEl) => {
    const rows = $(tableEl).find("tr").toArray();
    if (rows.length < 2) return;

    const firstRowCells = $(rows[0])
      .find("th, td")
      .map((__, c) => normalizeWhitespace($(c).text()))
      .get();

    const isPendingTable =
      firstRowCells.length === 2 &&
      /asignatura/i.test(firstRowCells[0]) &&
      /^crs?$|cr[eé]d/i.test(firstRowCells[1]);

    if (!isPendingTable) return;

    for (let r = 1; r < rows.length; r++) {
      const cells = $(rows[r])
        .find("td, th")
        .map((__, c) => normalizeWhitespace($(c).text()))
        .get();
      if (cells.length < 2) continue;

      const col0 = cells[0];
      const credits = Number.parseInt(cells[1], 10) || 0;
      const codeMatch = col0.match(/^([A-Z0-9-]{4,12})\s+(.+)$/i);
      const code = codeMatch ? codeMatch[1] : `PEN-${r}`;
      const name = toCleanName(codeMatch ? codeMatch[2] : col0);
      if (!name || seenPending.has(code)) continue;
      seenPending.add(code);

      pendingCourses.push({ code, name, credits });
    }
  });

  // Sort most recent academic period first (e.g. 2026/2 before 2023/3)
  grades.sort((a, b) => (b.period ?? "").localeCompare(a.period ?? ""));

  detected["Materias con calificación"] = String(grades.length);
  if (pendingCourses.length > 0) {
    detected["Asignaturas sin cursar"] = String(pendingCourses.length);
  }

  return {
    academic: {
      gpa,
      maxGpa: 4.0,
      termAverage: gpa > 0 ? Math.round((gpa / 4) * 1000) / 10 : 0,
      creditsCompleted,
      creditsTotal: Math.max(204, creditsCompleted),
      honorsLabel: getHonorsLabel(gpa, lastLevel),
      lastLevel,
    },
    grades,
    pendingCourses,
    detected,
  };
}

function parseAnnouncementsPageHtml(html: string): {
  announcements: AnnouncementItem[];
  detected: Record<string, string>;
} {
  const $ = cheerio.load(html);
  const detected: Record<string, string> = {};
  const announcements: AnnouncementItem[] = [];
  const seen = new Set<string>();

  // Match announcement cards, alerts, or list items in /anuncio.php
  $(".card, .alert, article, .list-group-item").each((_, el) => {
    const $el = $(el);
    if ($el.find(".card, article").length > 0) return;

    const fullText = normalizeWhitespace($el.text());
    if (!fullText || fullText.length < 20 || fullText.length > 1500) return;
    if (/sistema de gesti[oó]n del aprendizaje|todos los derechos reservados/i.test(fullText)) {
      return;
    }

    const heading = normalizeWhitespace(
      $el.find("h3, h4, h5, h6, .card-title, strong, b").first().text()
    );
    const title = heading && heading.length >= 4 && heading.length <= 120
      ? toCleanName(heading)
      : "Anuncio O&M";

    const dateMatch = fullText.match(
      /\b(\d{1,2}[/-]\d{1,2}[/-]\d{2,4}|\d{4}[/-]\d{1,2}[/-]\d{1,2})\b/
    );
    const dateLabel = dateMatch?.[1];

    let body = fullText;
    if (heading && body.startsWith(heading)) {
      body = normalizeWhitespace(body.slice(heading.length));
    }
    if (!body || body.length < 10) return;

    const key = normalizeForMatch(`${title}-${body.slice(0, 50)}`);
    if (seen.has(key)) return;
    seen.add(key);

    announcements.push({
      id: `ann-${announcements.length + 1}`,
      title,
      body: body.slice(0, 420),
      dateLabel,
    });
  });

  detected["Anuncios detectados"] = String(announcements.length);
  return { announcements: announcements.slice(0, 15), detected };
}

function parseFinancePageHtml(html: string): {
  financial: FinancialSummary;
  detected: Record<string, string>;
} {
  const $ = cheerio.load(html);
  const detected: Record<string, string> = {};
  const items: FinancialItem[] = [];
  const seenBlocks = new Set<string>();

  // Locate each real individual debt card/row (must have due date or debt period, skipping Total summary rows)
  $("div, li, tr, label").each((_, el) => {
    const $el = $(el);
    // Avoid giant parent wrappers; only inspect individual debt cards
    if ($el.find("div, tr").length > 8) return;

    const text = normalizeWhitespace($el.text());
    if (!text || text.length > 320) return;
    if (!/RD\$/i.test(text)) return;

    // Skip summary / total boxes (e.g. "Total Matrícula", "Rd$ 15,050.00")
    if (/^\s*(total|subtotal|rd\$)/i.test(text)) return;
    if (!/fecha de vencimiento|per[ií]odo de la deuda/i.test(text)) return;

    // Extract surcharge separately so main amount doesn't confuse it
    const surchargeMatch = text.match(/Recargo\s*:\s*RD\$\s*([\d,]+(?:\.\d{2})?)/i);
    const surchargeDop = surchargeMatch ? parseDopAmount(surchargeMatch[1]) : undefined;

    const textWithoutSurcharge = text.replace(/Recargo\s*:\s*RD\$\s*[\d,]+(?:\.\d{2})?/gi, "");
    const amountMatches = [...textWithoutSurcharge.matchAll(/RD\$\s*([\d,]+(?:\.\d{2})?)/gi)];
    if (amountMatches.length === 0) return;

    const amountDop = parseDopAmount(amountMatches[amountMatches.length - 1][1]);
    if (amountDop <= 0) return;

    const dueDate = text.match(/Fecha de vencimiento\s*:\s*([0-9/\-]{6,12})/i)?.[1];
    const period = text.match(/Per[ií]odo de la deuda\s*:\s*([0-9/\-]{4,10})/i)?.[1];
    const isVigente = /\bvigente\b/i.test(text) && !(surchargeDop && surchargeDop > 0);
    const hasSurcharge = !isVigente && Boolean(surchargeDop && surchargeDop > 0);

    // Extract clean title without trailing badge labels ("Recargo", "Vigente")
    const rawTitle =
      normalizeWhitespace($el.find("strong, b, h4, h5, h6").first().text()) ||
      normalizeWhitespace(text.split(/Recargo|Vigente|Fecha de vencimiento|Per[ií]odo de la deuda|RD\$/i)[0]);
    const cleanedTitle = normalizeWhitespace(rawTitle.replace(/\b(recargo|vigente)\b/gi, ""));
    if (!cleanedTitle || /^(total|rd\$)/i.test(cleanedTitle)) return;

    const title = toCleanName(cleanedTitle);

    const key = `${title}-${amountDop}-${dueDate ?? ""}-${period ?? ""}`;
    if (seenBlocks.has(key)) return;
    seenBlocks.add(key);

    items.push({
      title,
      amountDop,
      surchargeDop,
      dueDate,
      period,
      hasSurcharge,
    });
  });

  // Fallback: if no structured cards matched, scan whole body for RD$ debt lines
  if (items.length === 0) {
    const bodyText = normalizeWhitespace($("body").text());
    const surchargeMatch = bodyText.match(/Recargo\s*:\s*RD\$\s*([\d,]+(?:\.\d{2})?)/i);
    const withoutSurcharge = bodyText.replace(/Recargo\s*:\s*RD\$\s*[\d,]+(?:\.\d{2})?/gi, "");
    const mainMatch = withoutSurcharge.match(/RD\$\s*([\d,]+(?:\.\d{2})?)/i);
    if (mainMatch) {
      const amountDop = parseDopAmount(mainMatch[1]);
      if (amountDop > 0) {
        items.push({
          title: "Pago pendiente",
          amountDop,
          surchargeDop: surchargeMatch ? parseDopAmount(surchargeMatch[1]) : undefined,
          dueDate: bodyText.match(/Fecha de vencimiento\s*:\s*([0-9/\-]{6,12})/i)?.[1],
          period: bodyText.match(/Per[ií]odo de la deuda\s*:\s*([0-9/\-]{4,10})/i)?.[1],
          hasSurcharge: Boolean(surchargeMatch),
        });
      }
    }
  }

  const totalBalance = items.reduce((sum, item) => sum + item.amountDop, 0);
  const anySurcharge = items.some((i) => i.hasSurcharge);
  const first = items[0];

  detected["Cargos pendientes"] = String(items.length);
  detected["Balance detectado"] = `RD$ ${totalBalance.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
  if (first?.dueDate) detected["Vencimiento"] = first.dueDate;

  if (totalBalance > 0) {
    return {
      financial: {
        status: anySurcharge ? "vencido" : "pendiente",
        statusLabel: anySurcharge ? "Con recargo" : "Pendiente",
        balanceDop: totalBalance,
        nextDueDate: first?.dueDate
          ? `Vence ${first.dueDate}${first.period ? ` · ${first.period}` : ""}`
          : first?.title,
        lastPaymentLabel:
          first?.surchargeDop && first.surchargeDop > 0
            ? `${first.title} · Recargo RD$ ${first.surchargeDop.toFixed(0)}`
            : first?.title,
        items,
      },
      detected,
    };
  }

  return {
    financial: {
      status: "al_dia",
      statusLabel: "Al día",
      balanceDop: 0,
      nextDueDate: "Sin deudas pendientes registradas",
      items: [],
    },
    detected,
  };
}

function parseSchedulePageHtml(html: string): {
  courses: CourseItem[];
  notice?: string;
  detected: Record<string, string>;
} {
  const $ = cheerio.load(html);
  const bodyText = normalizeWhitespace($("body").text());
  const detected: Record<string, string> = {};

  const periodMatch = bodyText.match(
    /Horario correspondiente al per[ií]odo\s+([A-ZÁÉÍÓÚÑ/\s]+\d{4})/i
  );
  const emptyMatch = bodyText.match(
    /Usted no tiene asignaturas inscritas en este per[ií]odo\.?/i
  );

  let notice: string | undefined;
  if (emptyMatch) {
    notice = periodMatch
      ? `${normalizeWhitespace(periodMatch[1])}: ${emptyMatch[0]}`
      : emptyMatch[0];
    detected["Horario"] = notice;
  } else if (periodMatch) {
    detected["Período de horario"] = normalizeWhitespace(periodMatch[1]);
  }

  // Reuse profile table parser logic if enrolled schedule rows exist
  const parsed = parseProfileHtml(html, 200, "https://lms2.oymas.edu.do/universidad/horario-clases/");
  const scheduleCourses = parsed.courses.filter((c) => c.schedule || c.days.length > 0 || c.room);

  return {
    courses: scheduleCourses,
    notice,
    detected,
  };
}

function normalizeForMatch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function parseOymasDueDate(raw: string): {
  dueDateIso?: string;
  status: AssignmentItem["status"];
  countdownLabel: string;
} {
  const m = raw.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!m) {
    return { status: "sin_fecha", countdownLabel: raw || "Sin fecha" };
  }

  const p1 = Number.parseInt(m[1], 10);
  const p2 = Number.parseInt(m[2], 10);
  const year = Number.parseInt(m[3], 10);

  // O&M portal uses MM-DD-YYYY (e.g., 12-07-2026, 09/30/2026); handle DD-MM-YYYY if p1 > 12
  let month = p1;
  let day = p2;
  if (p1 > 12 && p2 <= 12) {
    day = p1;
    month = p2;
  }

  const due = new Date(year, month - 1, day);
  if (Number.isNaN(due.getTime())) {
    return { status: "sin_fecha", countdownLabel: raw };
  }

  const now = new Date();
  const todayMidnight = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const dueMidnight = new Date(due.getFullYear(), due.getMonth(), due.getDate());
  const diffDays = Math.round(
    (dueMidnight.getTime() - todayMidnight.getTime()) / (1000 * 60 * 60 * 24)
  );

  const dueDateIso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;

  if (diffDays === 0) {
    return { dueDateIso, status: "hoy", countdownLabel: "Vence hoy" };
  }
  if (diffDays === 1) {
    return { dueDateIso, status: "proxima", countdownLabel: "Vence mañana" };
  }
  if (diffDays > 1) {
    return { dueDateIso, status: "proxima", countdownLabel: `Faltan ${diffDays} días` };
  }
  if (diffDays === -1) {
    return { dueDateIso, status: "vencida", countdownLabel: "Finalizó ayer" };
  }
  return {
    dueDateIso,
    status: "vencida",
    countdownLabel: `Finalizó hace ${Math.abs(diffDays)} días`,
  };
}

function parseAsignaturasPageHtml(
  html: string,
  baseUrl: string = "https://lms2.oymas.edu.do/asignaturas.php"
): {
  term?: string;
  courses: CourseItem[];
  detected: Record<string, string>;
} {
  const $ = cheerio.load(html);
  const bodyText = normalizeWhitespace($("body").text());
  const detected: Record<string, string> = {};
  const courses: CourseItem[] = [];
  const accents: CourseItem["accent"][] = ["blue", "indigo", "emerald", "violet", "amber", "rose"];

  const termMatch = bodyText.match(
    /Asignaturas\s+per[ií]odo\s+([A-ZÁÉÍÓÚÑ/\s-]+\d{4}(?:\/[123])?)/i
  );
  const term = termMatch ? toCleanName(normalizeWhitespace(termMatch[1])) : undefined;
  if (term) detected["Período activo"] = term;

  const seenCodes = new Set<string>();

  $('a[href*="go-to-asignatura"]').each((idx, anchor) => {
    const rawHref = $(anchor).attr("href") ?? "";
    let courseUrl = rawHref;
    try {
      courseUrl = new URL(rawHref, baseUrl).toString();
    } catch {
      // Keep rawHref
    }

    // Walk up to the enclosing card container containing "Sección:" or "Créditos:"
    let container = $(anchor).parent();
    for (let depth = 0; depth < 5; depth++) {
      const t = normalizeWhitespace(container.text());
      if (/secci[oó]n\s*:/i.test(t) || /cr[eé]ditos\s*:/i.test(t)) break;
      if (container.parent().length) container = container.parent();
    }

    const cardText = normalizeWhitespace(container.text());
    const headingText = normalizeWhitespace(
      container.find("h1, h2, h3, h4, h5, h6, strong, .card-title").first().text()
    );

    const titleAndCodeSource = headingText || cardText;
    const codeMatch = titleAndCodeSource.match(/\(\s*([A-Z0-9-]{4,12})\s*\)/i);
    const code = codeMatch?.[1] ?? `MAT-${idx + 1}`;
    if (seenCodes.has(code)) return;
    seenCodes.add(code);

    const rawName = normalizeWhitespace(
      titleAndCodeSource
        .replace(/\(\s*[A-Z0-9-]{4,12}\s*\)/i, "")
        .split(/Entrar a la asignatura|Secci[oó]n\s*:/i)[0]
    );
    const name = toCleanName(rawName || `Asignatura ${code}`);

    const secMatch = cardText.match(/Secci[oó]n\s*:\s*([A-Z0-9-]+)/i);
    const credMatch = cardText.match(/Cr[eé]ditos\s*:\s*(\d{1,2})/i);
    const profMatch = cardText.match(/Profesor\s*:\s*([^|]+)$/i);

    const section = secMatch?.[1] ? `Sec. ${secMatch[1]}` : "Sec. Activa";
    const credits = credMatch ? Number.parseInt(credMatch[1], 10) || 3 : 3;
    const professor = profMatch ? toCleanName(profMatch[1]) : "Docente O&M";

    courses.push({
      id: `${code.toLowerCase()}-${idx}`,
      code,
      name,
      section,
      credits,
      room: "",
      schedule: "",
      days: [],
      startTime: "--:--",
      endTime: "--:--",
      professor,
      modality: "Presencial",
      accent: accents[courses.length % accents.length],
      courseUrl,
    });
  });

  if (courses.length > 0) {
    detected["Asignaturas con aula"] = String(courses.length);
  }

  return { term, courses, detected };
}

function parseAssignmentsPageHtml(html: string): {
  assignments: AssignmentItem[];
  detected: Record<string, string>;
} {
  const $ = cheerio.load(html);
  const detected: Record<string, string> = {};
  const assignments: AssignmentItem[] = [];
  const seen = new Set<string>();

  $("div, li, article, tr").each((_, el) => {
    const $el = $(el);
    // Avoid outer page containers; target individual assignment cards
    if ($el.find("div, article, li").length > 8) return;

    const text = normalizeWhitespace($el.text());
    if (!text || text.length > 600) return;
    if (!/Fecha de entrega\s*:/i.test(text)) return;

    const dueMatch = text.match(/Fecha de entrega\s*:\s*([0-9/-]{6,12})/i);
    const dueDateRaw = dueMatch?.[1] ?? "";
    const pointsMatch = text.match(
      /Fecha de entrega\s*:\s*[0-9/-]{6,12}\s*\|\s*([^|\n]{3,60})/i
    );

    // Extract title from heading/strong/b inside card
    const headingText = normalizeWhitespace(
      $el.find("h3, h4, h5, h6, strong, b, .card-title").first().text()
    );

    // Extract "COURSE | PROFESSOR | SECTION" metadata line
    let courseName = "";
    let professor = "";
    let section = "";
    let description = "";

    const childLines: string[] = [];
    $el.find("h3, h4, h5, h6, p, span, div, small, strong, b").each((__, child) => {
      if ($(child).children().length > 0) return;
      const line = normalizeWhitespace($(child).text());
      if (line && !childLines.includes(line)) {
        childLines.push(line);
      }
    });

    for (const line of childLines) {
      if (/Fecha de entrega/i.test(line)) continue;
      if (line.includes("|")) {
        const parts = line.split("|").map((p) => normalizeWhitespace(p)).filter(Boolean);
        if (parts.length >= 2 && !courseName) {
          courseName = toCleanName(parts[0]);
          if (parts[1]) professor = toCleanName(parts[1]);
          if (parts[2]) section = parts[2];
        }
      }
    }

    // Fallback regex on full text for "COURSE | PROFESSOR | SECTION" if not split into leaf elements
    if (!courseName) {
      const beforeDate = text.split(/Fecha de entrega/i)[0] ?? "";
      const pipeMatch = beforeDate.match(/([^|]{4,80})\|\s*([^|]{4,60})\|\s*([A-Z0-9-]{2,10})/i);
      if (pipeMatch) {
        let candidateCourse = normalizeWhitespace(pipeMatch[1]);
        if (headingText && candidateCourse.startsWith(headingText)) {
          candidateCourse = normalizeWhitespace(candidateCourse.slice(headingText.length));
        }
        courseName = toCleanName(candidateCourse);
        professor = toCleanName(pipeMatch[2]);
        section = normalizeWhitespace(pipeMatch[3]);
      }
    }

    const title = toCleanName(headingText || childLines[0] || "Asignación");

    // Extract description (text after points/date)
    const afterDate = text.split(/Fecha de entrega\s*:\s*[0-9/-]{6,12}/i)[1] ?? "";
    const cleanedAfter = normalizeWhitespace(
      afterDate.replace(/^\s*\|\s*(?:No tiene puntuaci[oó]n|\d+(?:\.\d+)?\s*(?:pts?|puntos?))/i, "")
    );
    if (cleanedAfter && normalizeForMatch(cleanedAfter) !== normalizeForMatch(title)) {
      description = cleanedAfter;
    }

    // Extract clean points label
    let pointsLabel = pointsMatch?.[1] ? normalizeWhitespace(pointsMatch[1]) : undefined;
    if (pointsLabel) {
      const knownPts = pointsLabel.match(/^(No tiene puntuaci[oó]n|\d+(?:\.\d+)?\s*(?:pts?|puntos?))/i);
      if (knownPts) pointsLabel = knownPts[1];
    }

    const dedupeKey = `${normalizeForMatch(title)}-${normalizeForMatch(courseName)}-${dueDateRaw}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    const parsedDate = parseOymasDueDate(dueDateRaw);

    assignments.push({
      id: `asg-${assignments.length + 1}`,
      title,
      courseName: courseName || "Asignatura",
      professor: professor || undefined,
      section: section || undefined,
      dueDateRaw,
      dueDateIso: parsedDate.dueDateIso,
      pointsLabel,
      description: description || undefined,
      status: parsedDate.status,
      countdownLabel: parsedDate.countdownLabel,
    });
  });

  // Sort urgent first (hoy -> proxima -> vencida)
  const order: Record<AssignmentItem["status"], number> = {
    hoy: 0,
    proxima: 1,
    sin_fecha: 2,
    vencida: 3,
  };
  assignments.sort((a, b) => order[a.status] - order[b.status]);

  detected["Asignaciones detectadas"] = String(assignments.length);
  return { assignments, detected };
}

function attachAssignmentsToCourses(
  courses: CourseItem[],
  assignments: AssignmentItem[]
): { courses: CourseItem[]; assignments: AssignmentItem[] } {
  const clonedCourses = courses.map((c) => ({ ...c, assignments: [] as AssignmentItem[] }));

  const enrichedAssignments = assignments.map((asg) => {
    const targetName = normalizeForMatch(asg.courseName);
    const targetSec = asg.section ? normalizeForMatch(asg.section) : "";
    const targetProf = asg.professor ? normalizeForMatch(asg.professor) : "";

    const matchedCourse = clonedCourses.find((c) => {
      const cName = normalizeForMatch(c.name);
      if (targetName && (cName.includes(targetName) || targetName.includes(cName))) {
        return true;
      }
      if (targetProf && normalizeForMatch(c.professor).includes(targetProf)) {
        return true;
      }
      if (targetSec && normalizeForMatch(c.section).includes(targetSec)) {
        return true;
      }
      return false;
    });

    if (matchedCourse) {
      const linked: AssignmentItem = {
        ...asg,
        courseCode: matchedCourse.code,
        courseUrl: matchedCourse.courseUrl,
      };
      matchedCourse.assignments.push(linked);
      return linked;
    }

    return asg;
  });

  return { courses: clonedCourses, assignments: enrichedAssignments };
}

function format24hTo12h(timeRaw: string): string {
  const m = timeRaw.trim().match(/^(\d{1,2}):(\d{2})/);
  if (!m) return timeRaw;
  const h24 = Number.parseInt(m[1], 10);
  const min = m[2];
  const suffix = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${min} ${suffix}`;
}

function parseConferenceDate(
  dateRaw: string,
  timeFormatted: string
): {
  dateIso?: string;
  status: ConferenceItem["status"];
  countdownLabel: string;
} {
  const m = dateRaw.trim().match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/);
  if (!m) {
    return {
      status: "sin_fecha",
      countdownLabel: [dateRaw, timeFormatted].filter(Boolean).join(" · ") || "Programada",
    };
  }

  // /conferencia/ explicitly uses (día/mes/año): e.g. 07-12-2026 = Dec 7, 2026
  let day = Number.parseInt(m[1], 10);
  let month = Number.parseInt(m[2], 10);
  const year = Number.parseInt(m[3], 10);
  if (month > 12 && day <= 12) {
    const tmp = day;
    day = month;
    month = tmp;
  }

  const confDate = new Date(year, month - 1, day);
  if (Number.isNaN(confDate.getTime())) {
    return { status: "sin_fecha", countdownLabel: dateRaw };
  }

  const now = new Date();
  const todayMid = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const confMid = new Date(confDate.getFullYear(), confDate.getMonth(), confDate.getDate());
  const diffDays = Math.round((confMid.getTime() - todayMid.getTime()) / (1000 * 60 * 60 * 24));
  const dateIso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  const suffix = timeFormatted ? ` · ${timeFormatted}` : "";

  if (diffDays === 0) return { dateIso, status: "hoy", countdownLabel: `Hoy${suffix}` };
  if (diffDays === 1) return { dateIso, status: "proxima", countdownLabel: `Mañana${suffix}` };
  if (diffDays > 1) return { dateIso, status: "proxima", countdownLabel: `En ${diffDays} días${suffix}` };
  if (diffDays === -1) return { dateIso, status: "pasada", countdownLabel: `Ayer${suffix}` };
  return { dateIso, status: "pasada", countdownLabel: `Hace ${Math.abs(diffDays)} días` };
}

function parseConferencesPageHtml(
  html: string,
  baseUrl: string = "https://lms2.oymas.edu.do/conferencia/"
): {
  conferences: ConferenceItem[];
  detected: Record<string, string>;
} {
  const $ = cheerio.load(html);
  const detected: Record<string, string> = {};
  const conferences: ConferenceItem[] = [];
  const seen = new Set<string>();

  const joinLinks = $("a[href]").filter((_, el) =>
    /ir a la conferencia|unirse|entrar a la conferencia|videoconferencia/i.test(
      normalizeWhitespace($(el).text())
    )
  );

  joinLinks.each((idx, anchor) => {
    const rawHref = ($(anchor).attr("href") ?? "").trim();
    if (!rawHref || rawHref === "#" || rawHref.startsWith("javascript:")) return;

    let joinUrl = rawHref;
    try {
      joinUrl = new URL(rawHref, baseUrl).toString();
    } catch {
      // keep rawHref
    }

    // Walk up to the enclosing .card container containing Profesor / Asignatura / Fecha del encuentro
    let container = $(anchor).closest(".card");
    if (!container.length) {
      container = $(anchor).parent();
      for (let depth = 0; depth < 5; depth++) {
        const t = normalizeWhitespace(container.text());
        if (/fecha del encuentro|hora programada|profesor\s*:/i.test(t)) break;
        if (container.parent().length) container = container.parent();
      }
    }

    const cardText = normalizeWhitespace(container.text());
    const headerText = normalizeWhitespace(
      container.find(".card-header, .bg-primary, h3, h4").first().text()
    );

    const profMatch = cardText.match(
      /Profesor\s*:\s*(.+?)(?=Asignatura\s*:|Secci[oó]n\s*:|\d{1,2}[/-]\d{1,2}[/-]\d{4}|$)/i
    );
    const courseMatch = cardText.match(
      /Asignatura\s*:\s*(.+?)(?=Secci[oó]n\s*:|\d{1,2}[/-]\d{1,2}[/-]\d{4}|Fecha|$)/i
    );
    const secMatch = cardText.match(
      /Secci[oó]n\s*:\s*(?:SECCI[OÓ]N\s*)?([A-Z0-9-]+)/i
    );
    const dateMatch = cardText.match(/(\d{1,2}[/-]\d{1,2}[/-]\d{4})\s*Fecha del encuentro/i) ||
      cardText.match(/\b(\d{1,2}[/-]\d{1,2}[/-]\d{4})\b/);
    const timeMatch = cardText.match(/(\d{1,2}:\d{2})\s*Hora programada/i) ||
      cardText.match(/\b(\d{1,2}:\d{2})\b/);
    const durMatch = cardText.match(/(\d+\s*hora\(s\)|\d+\s*(?:horas?|min(?:utos)?))\s*Duraci[oó]n/i) ||
      cardText.match(/(\d+\s*hora\(s\))/i);

    const courseNameRaw =
      (courseMatch?.[1] ? normalizeWhitespace(courseMatch[1]) : "") ||
      (headerText && !/^videoconferencia$/i.test(headerText) ? headerText : "Videoconferencia");
    const courseName = toCleanName(courseNameRaw);
    const professor = profMatch?.[1] ? toCleanName(profMatch[1]) : undefined;
    const section = secMatch?.[1] ? normalizeWhitespace(secMatch[1]) : undefined;

    // Extract meeting title inside .card-body (first heading/text before "Profesor:")
    const bodyEl = container.find(".card-body").first();
    const bodyText = normalizeWhitespace(bodyEl.length ? bodyEl.text() : cardText);
    const titleBeforeProf = normalizeWhitespace(bodyText.split(/Profesor\s*:/i)[0]);
    const bodyHeading = normalizeWhitespace(
      (bodyEl.length ? bodyEl : container).find("h4, h5, h6, .card-title, strong, p").first().text()
    );
    const rawTitle =
      (titleBeforeProf && titleBeforeProf.length >= 3 && titleBeforeProf.length <= 160
        ? titleBeforeProf
        : bodyHeading) || courseName;
    const title = toCleanName(rawTitle);

    const dateRaw = dateMatch?.[1] ?? "";
    const timeRaw = timeMatch?.[1] ?? "";
    const timeFormatted = timeRaw ? format24hTo12h(timeRaw) : "";
    const duration = durMatch?.[1] ? normalizeWhitespace(durMatch[1]) : undefined;

    const dedupeKey = `${normalizeForMatch(title)}-${dateRaw}-${timeRaw}-${joinUrl}`;
    if (seen.has(dedupeKey)) return;
    seen.add(dedupeKey);

    const parsedDate = parseConferenceDate(dateRaw, timeFormatted);

    conferences.push({
      id: `conf-${idx + 1}`,
      title,
      courseName,
      professor,
      section,
      dateRaw,
      dateIso: parsedDate.dateIso,
      timeRaw,
      timeFormatted,
      duration,
      joinUrl,
      status: parsedDate.status,
      countdownLabel: parsedDate.countdownLabel,
    });
  });

  // Sort today first, then upcoming (soonest first), then past
  const order: Record<ConferenceItem["status"], number> = {
    hoy: 0,
    proxima: 1,
    sin_fecha: 2,
    pasada: 3,
  };
  conferences.sort((a, b) => {
    if (order[a.status] !== order[b.status]) return order[a.status] - order[b.status];
    return `${a.dateIso ?? ""} ${a.timeRaw}`.localeCompare(`${b.dateIso ?? ""} ${b.timeRaw}`);
  });

  detected["Videoconferencias"] = String(conferences.length);
  return { conferences, detected };
}

function attachConferencesToCourses(
  courses: CourseItem[],
  conferences: ConferenceItem[]
): { courses: CourseItem[]; conferences: ConferenceItem[] } {
  const clonedCourses = courses.map((c) => ({ ...c, conferences: [] as ConferenceItem[] }));

  const enrichedConferences = conferences.map((conf) => {
    const targetName = normalizeForMatch(conf.courseName);
    const targetProf = conf.professor ? normalizeForMatch(conf.professor) : "";
    const targetSec = conf.section ? normalizeForMatch(conf.section) : "";

    const matchedCourse = clonedCourses.find((c) => {
      const cName = normalizeForMatch(c.name);
      if (targetName && (cName.includes(targetName) || targetName.includes(cName))) return true;
      if (targetProf && normalizeForMatch(c.professor).includes(targetProf)) return true;
      if (targetSec && normalizeForMatch(c.section).includes(targetSec)) return true;
      return false;
    });

    if (matchedCourse) {
      const linked: ConferenceItem = { ...conf, courseCode: matchedCourse.code };
      matchedCourse.conferences.push(linked);
      return linked;
    }

    return conf;
  });

  return { courses: clonedCourses, conferences: enrichedConferences };
}

export async function OPTIONS(request: NextRequest): Promise<NextResponse> {
  return new NextResponse(null, {
    status: 204,
    headers: buildCorsHeaders(request),
  });
}

export async function GET(request: NextRequest): Promise<NextResponse<OymasApiResponse>> {
  const headers = buildCorsHeaders(request);
  const syncToken = resolveRequestToken(request);
  const synced = await getSyncedOymasData(syncToken);

  if (!synced) {
    return NextResponse.json(
      {
        ok: false,
        reason: "NO_SYNCED_DATA",
        message: "Aún no hay datos sincronizados para este código.",
      },
      { status: 200, headers }
    );
  }

  return NextResponse.json({ ok: true, data: synced }, { status: 200, headers });
}

export async function DELETE(request: NextRequest): Promise<NextResponse> {
  const syncToken = resolveRequestToken(request);
  await setSyncedOymasData(null, syncToken);
  return NextResponse.json({ ok: true }, { status: 200, headers: buildCorsHeaders(request) });
}

export async function POST(request: NextRequest): Promise<NextResponse<OymasApiResponse>> {
  const headers = buildCorsHeaders(request);
  let body: OymasRequestBody;

  try {
    body = (await request.json()) as OymasRequestBody;
  } catch {
    return NextResponse.json(
      {
        ok: false,
        reason: "INVALID_REQUEST",
        message: "El cuerpo de la petición no es un JSON válido.",
      },
      { status: 400, headers }
    );
  }

  const syncToken = resolveRequestToken(request, body.syncToken);

  // Modo Demo (respaldo local inmediato sin cookie)
  if (body.demo === true) {
    return NextResponse.json(
      {
        ok: true,
        data: getMockOymasData(),
      },
      { status: 200, headers }
    );
  }

  // Modo Sincronización Completa Multipágina desde Extensión de Chrome
  if (body.pages && typeof body.pages === "object") {
    const previous = await getSyncedOymasData(syncToken);
    const {
      profile,
      asignaturas,
      assignments,
      conferences,
      announcements,
      grades,
      finance,
      schedule,
    } = body.pages;
    const syncedPages: string[] = [];

    let base: OymasDashboardData =
      profile?.html
        ? parseProfileHtml(profile.html, 200, profile.url || OYMAS_PROFILE_URL)
        : previous && previous.mode === "live"
          ? { ...previous }
          : parseProfileHtml(
              asignaturas?.html || grades?.html || finance?.html || schedule?.html || "<html></html>",
              200,
              asignaturas?.url || grades?.url || finance?.url || schedule?.url || OYMAS_PROFILE_URL
            );

    if (profile?.html) syncedPages.push("profile.php");

    const extraDetected: Record<string, string> = { ...base.debug.detectedFields };
    const warnings: string[] = [];

    // Enrich courses with real sections, term, and classroom URLs from /asignaturas.php
    if (asignaturas?.html) {
      const a = parseAsignaturasPageHtml(asignaturas.html, asignaturas.url);
      if (a.term) {
        base = {
          ...base,
          student: { ...base.student, term: a.term },
        };
      }
      if (a.courses.length > 0) {
        if (base.courses.length > 0) {
          base = {
            ...base,
            courses: base.courses.map((existing) => {
              const match = a.courses.find(
                (c) =>
                  c.code === existing.code ||
                  normalizeForMatch(c.name) === normalizeForMatch(existing.name)
              );
              return match
                ? {
                    ...existing,
                    section: match.section,
                    courseUrl: match.courseUrl,
                    credits: match.credits || existing.credits,
                  }
                : existing;
            }),
          };
        } else {
          base = { ...base, courses: a.courses };
        }
      }
      Object.assign(extraDetected, a.detected);
      syncedPages.push("asignaturas.php");
    }

    // Parse and attach assignments from /assignment.php
    if (assignments?.html) {
      const parsedAsg = parseAssignmentsPageHtml(assignments.html);
      const linked = attachAssignmentsToCourses(base.courses, parsedAsg.assignments);
      base = {
        ...base,
        courses: linked.courses,
        assignments: linked.assignments,
      };
      Object.assign(extraDetected, parsedAsg.detected);
      syncedPages.push("assignment.php");
    }

    // Parse and attach conferences from /conferencia/
    if (conferences?.html) {
      const parsedConf = parseConferencesPageHtml(conferences.html, conferences.url);
      const linkedConf = attachConferencesToCourses(base.courses, parsedConf.conferences);
      base = {
        ...base,
        courses: linkedConf.courses,
        conferences: linkedConf.conferences,
      };
      Object.assign(extraDetected, parsedConf.detected);
      syncedPages.push("conferencia");
    }

    if (announcements?.html) {
      const ann = parseAnnouncementsPageHtml(announcements.html);
      base = {
        ...base,
        announcements: ann.announcements,
      };
      Object.assign(extraDetected, ann.detected);
      syncedPages.push("anuncio.php");
    }

    if (grades?.html) {
      const g = parseGradesPageHtml(grades.html);
      base = {
        ...base,
        academic: {
          ...base.academic,
          ...g.academic,
        },
        grades: g.grades.length > 0 ? g.grades : base.grades,
        pendingCourses: g.pendingCourses.length > 0 ? g.pendingCourses : base.pendingCourses,
      };
      Object.assign(extraDetected, g.detected);
      syncedPages.push("relacion-materias");
    }

    if (finance?.html) {
      const f = parseFinancePageHtml(finance.html);
      base = {
        ...base,
        financial: f.financial,
      };
      Object.assign(extraDetected, f.detected);
      syncedPages.push("estado-financiero");
    }

    if (schedule?.html) {
      const s = parseSchedulePageHtml(schedule.html);
      if (s.courses.length > 0) {
        base = { ...base, courses: s.courses };
      }
      if (s.notice) {
        base.debug.scheduleNotice = s.notice;
      }
      Object.assign(extraDetected, s.detected);
      syncedPages.push("horario-clases");
    }

    warnings.push(
      `Sincronización completa en vivo (${syncedPages.join(", ")}). Todos tus datos reales se actualizaron desde tu sesión de Chrome.`
    );

    const finalData: OymasDashboardData = {
      ...base,
      debug: {
        ...base.debug,
        syncedPages,
        detectedFields: extraDetected,
        warnings,
        fetchedAt: new Date().toISOString(),
      },
    };

    const canonicalId = resolveCanonicalSyncId(finalData.student.matricula, syncToken);
    await setSyncedOymasData(finalData, canonicalId);
    if (canonicalId !== syncToken && syncToken !== "local-default") {
      await setSyncedOymasData(finalData, syncToken);
    }
    return NextResponse.json(
      { ok: true, syncId: canonicalId, data: finalData },
      { status: 200, headers }
    );
  }

  // Modo Sincronización Directa de 1 página desde Extensión de Chrome
  if (typeof body.html === "string" && body.html.trim().length > 0) {
    const safeUrl =
      typeof body.sourceUrl === "string" && body.sourceUrl.startsWith("http")
        ? body.sourceUrl
        : OYMAS_PROFILE_URL;

    const $check = cheerio.load(body.html);
    const title = normalizeWhitespace($check("title").first().text());

    if (isCloudflareOrLoginChallenge(body.html, title)) {
      return NextResponse.json(
        {
          ok: false,
          reason: "SESSION_EXPIRED_OR_CF",
          status: 403,
          message:
            "La pestaña enviada todavía muestra el desafío de Cloudflare. Completa el inicio de sesión en Chrome antes de sincronizar.",
        },
        { status: 403, headers }
      );
    }

    const previous = await getSyncedOymasData(syncToken);

    // Detect specialized O&M pages and merge cleanly with existing profile
    if (/relacion-materias/i.test(safeUrl)) {
      const g = parseGradesPageHtml(body.html);
      const base = previous && previous.mode === "live" ? previous : parseProfileHtml(body.html, 200, safeUrl);
      const merged: OymasDashboardData = {
        ...base,
        academic: { ...base.academic, ...g.academic },
        grades: g.grades,
        pendingCourses: g.pendingCourses.length > 0 ? g.pendingCourses : base.pendingCourses,
        debug: {
          ...base.debug,
          detectedFields: { ...base.debug.detectedFields, ...g.detected },
          fetchedAt: new Date().toISOString(),
        },
      };
      await setSyncedOymasData(merged, syncToken);
      return NextResponse.json({ ok: true, data: merged }, { status: 200, headers });
    }

    if (/estado-financiero/i.test(safeUrl)) {
      const f = parseFinancePageHtml(body.html);
      const base = previous && previous.mode === "live" ? previous : parseProfileHtml(body.html, 200, safeUrl);
      const merged: OymasDashboardData = {
        ...base,
        financial: f.financial,
        debug: {
          ...base.debug,
          detectedFields: { ...base.debug.detectedFields, ...f.detected },
          fetchedAt: new Date().toISOString(),
        },
      };
      await setSyncedOymasData(merged, syncToken);
      return NextResponse.json({ ok: true, data: merged }, { status: 200, headers });
    }

    if (/horario-clases/i.test(safeUrl)) {
      const s = parseSchedulePageHtml(body.html);
      const base = previous && previous.mode === "live" ? previous : parseProfileHtml(body.html, 200, safeUrl);
      const merged: OymasDashboardData = {
        ...base,
        courses: s.courses.length > 0 ? s.courses : base.courses,
        debug: {
          ...base.debug,
          scheduleNotice: s.notice,
          detectedFields: { ...base.debug.detectedFields, ...s.detected },
          fetchedAt: new Date().toISOString(),
        },
      };
      await setSyncedOymasData(merged, syncToken);
      return NextResponse.json({ ok: true, data: merged }, { status: 200, headers });
    }

    const parsedData = parseProfileHtml(body.html, 200, safeUrl);

    // If syncing a secondary page (e.g. /asignaturas.php), preserve already-synced student profile, grades & finances
    const mergedData: OymasDashboardData =
      previous && previous.mode === "live" && !/profile\.php/i.test(safeUrl)
        ? {
            ...previous,
            courses: parsedData.courses.length > 0 ? parsedData.courses : previous.courses,
            portalLinks:
              parsedData.portalLinks.length > 0 ? parsedData.portalLinks : previous.portalLinks,
            debug: {
              ...previous.debug,
              sourceUrl: safeUrl,
              fetchedAt: new Date().toISOString(),
              detectedFields: {
                ...previous.debug.detectedFields,
                ...parsedData.debug.detectedFields,
              },
            },
          }
        : parsedData;

    const canonicalId = resolveCanonicalSyncId(mergedData.student.matricula, syncToken);
    await setSyncedOymasData(mergedData, canonicalId);
    if (canonicalId !== syncToken && syncToken !== "local-default") {
      await setSyncedOymasData(mergedData, syncToken);
    }

    return NextResponse.json(
      {
        ok: true,
        syncId: canonicalId,
        data: mergedData,
      },
      { status: 200, headers }
    );
  }

  const cleanCookie = typeof body.cookie === "string" ? sanitizeCookie(body.cookie) : "";
  if (!cleanCookie) {
    return NextResponse.json(
      {
        ok: false,
        reason: "MISSING_COOKIE",
        message: "Debes proporcionar una cadena Cookie válida de lms2.oymas.edu.do o activar el Modo Demo.",
      },
      { status: 400, headers }
    );
  }

  const cleanUserAgent =
    typeof body.userAgent === "string" && body.userAgent.trim().length > 0
      ? body.userAgent.trim()
      : DEFAULT_USER_AGENT;

  try {
    const upstreamResponse = await fetch(OYMAS_PROFILE_URL, {
      method: "GET",
      headers: {
        Cookie: cleanCookie,
        "User-Agent": cleanUserAgent,
        Accept: "text/html",
        Referer: OYMAS_REFERER,
      },
      redirect: "manual",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });

    // Sesión expirada (redirección 302 al login) o bloqueo Cloudflare (403)
    if (
      upstreamResponse.status === 302 ||
      upstreamResponse.status === 403 ||
      upstreamResponse.status === 301 ||
      upstreamResponse.status === 303 ||
      upstreamResponse.status === 307 ||
      upstreamResponse.status === 308
    ) {
      return NextResponse.json(
        {
          ok: false,
          reason: "SESSION_EXPIRED_OR_CF",
          status: upstreamResponse.status,
          message:
            upstreamResponse.status === 403
              ? "Cloudflare rechazó la petición (HTTP 403). Verifica que el User-Agent y las cookies (incluyendo cf_clearance) coincidan con tu navegador."
              : `El portal redirigió la sesión (HTTP ${upstreamResponse.status}). Tu cookie PHPSESSID probablemente expiró.`,
        },
        { status: upstreamResponse.status === 403 ? 403 : 401, headers }
      );
    }

    if (upstreamResponse.status !== 200) {
      return NextResponse.json(
        {
          ok: false,
          reason: "UPSTREAM_ERROR",
          status: upstreamResponse.status,
          message: `El portal respondió con un estado inesperado (HTTP ${upstreamResponse.status}).`,
        },
        { status: 502, headers }
      );
    }

    const html = await upstreamResponse.text();
    const $check = cheerio.load(html);
    const title = normalizeWhitespace($check("title").first().text());

    if (isCloudflareOrLoginChallenge(html, title)) {
      return NextResponse.json(
        {
          ok: false,
          reason: "SESSION_EXPIRED_OR_CF",
          status: 403,
          message:
            "Se recibió una página de desafío de Cloudflare en lugar del perfil. Actualiza tu Cookie y User-Agent desde el navegador.",
        },
        { status: 403, headers }
      );
    }

    const parsedData = parseProfileHtml(html, upstreamResponse.status);
    const canonicalId = resolveCanonicalSyncId(parsedData.student.matricula, syncToken);
    await setSyncedOymasData(parsedData, canonicalId);

    return NextResponse.json(
      {
        ok: true,
        syncId: canonicalId,
        data: parsedData,
      },
      { status: 200, headers }
    );
  } catch (error: unknown) {
    const isTimeout =
      error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");

    return NextResponse.json(
      {
        ok: false,
        reason: "UPSTREAM_ERROR",
        message: isTimeout
          ? "Tiempo de espera agotado al conectar con lms2.oymas.edu.do (15s)."
          : "No se pudo establecer conexión con el servidor de O&MAS. Verifica tu red local e intenta nuevamente.",
      },
      { status: 502, headers }
    );
  }
}
