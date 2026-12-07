const DEFAULT_SERVER_URL = "http://localhost:3000";

const tabBadge = document.getElementById("tabBadge");
const tabUrlEl = document.getElementById("tabUrl");
const syncTokenInput = document.getElementById("syncTokenInput");
const serverUrlInput = document.getElementById("serverUrlInput");
const syncBtn = document.getElementById("syncBtn");
const openAppBtn = document.getElementById("openAppBtn");
const statusBox = document.getElementById("statusBox");

let currentTab = null;

function generateToken() {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const pick = (n) =>
    Array.from({ length: n }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  return `OYM-${pick(4)}-${pick(4)}`;
}

function getCleanServerUrl() {
  const raw = (serverUrlInput.value || DEFAULT_SERVER_URL).trim().replace(/\/+$/, "");
  return /^https?:\/\//i.test(raw) ? raw : DEFAULT_SERVER_URL;
}

function getCleanToken() {
  const raw = (syncTokenInput.value || "").trim().toUpperCase().replace(/[^A-Z0-9_-]/g, "");
  return raw.length >= 4 ? raw : "";
}

function setStatus(type, text) {
  statusBox.className = `status show ${type}`;
  statusBox.textContent = text;
}

async function saveSettings() {
  const token = getCleanToken();
  const serverUrl = getCleanServerUrl();
  syncTokenInput.value = token;
  serverUrlInput.value = serverUrl;
  await chrome.storage.local.set({ oymSyncToken: token, oymServerUrl: serverUrl });
  return { token, serverUrl };
}

async function init() {
  const stored = await chrome.storage.local.get(["oymSyncToken", "oymServerUrl"]);
  const token = stored.oymSyncToken || "";
  const serverUrl = stored.oymServerUrl || DEFAULT_SERVER_URL;
  syncTokenInput.value = token;
  serverUrlInput.value = serverUrl;
  await chrome.storage.local.set({ oymSyncToken: token, oymServerUrl: serverUrl });

  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  currentTab = tab || null;

  const url = tab?.url || "";
  tabUrlEl.textContent = url || "Pestaña sin URL";

  const isOymas = /^https?:\/\/[^/]*oymas\.edu\.do/i.test(url);

  if (isOymas) {
    tabBadge.className = "badge badge-ok";
    tabBadge.textContent = "Portal O&M detectado";
    syncBtn.disabled = false;
  } else {
    tabBadge.className = "badge badge-warn";
    tabBadge.textContent = "Abre primero lms2.oymas.edu.do";
    syncBtn.disabled = true;
  }
}

syncTokenInput.addEventListener("change", () => void saveSettings());
serverUrlInput.addEventListener("change", () => void saveSettings());

syncBtn.addEventListener("click", async () => {
  if (!currentTab?.id) return;

  const { token, serverUrl } = await saveSettings();
  const apiUrl = `${serverUrl}/api/oymas`;
  const appUrl = `${serverUrl}/?synced=1&token=${encodeURIComponent(token)}`;

  syncBtn.disabled = true;
  syncBtn.textContent = "Sincronizando 8 módulos...";
  statusBox.className = "status";

  try {
    const results = await chrome.scripting.executeScript({
      target: { tabId: currentTab.id },
      func: async () => {
        const currentUrl = window.location.href;
        const currentHtml = document.documentElement.outerHTML;
        const origin = window.location.origin;

        const targets = {
          profile: `${origin}/profile.php`,
          asignaturas: `${origin}/asignaturas.php`,
          assignments: `${origin}/assignment.php`,
          conferences: `${origin}/conferencia/`,
          announcements: `${origin}/anuncio.php`,
          grades: `${origin}/universidad/relacion-materias/`,
          finance: `${origin}/universidad/estado-financiero/`,
          schedule: `${origin}/universidad/horario-clases/`,
        };

        const pages = {};

        const normalizePath = (u) => {
          try {
            return new URL(u).pathname.replace(/\/+$/, "");
          } catch {
            return u;
          }
        };

        const currentPath = normalizePath(currentUrl);

        await Promise.all(
          Object.entries(targets).map(async ([key, targetUrl]) => {
            if (normalizePath(targetUrl) === currentPath) {
              pages[key] = { html: currentHtml, url: currentUrl };
              return;
            }
            try {
              const resp = await fetch(targetUrl, {
                method: "GET",
                credentials: "include",
              });
              if (resp.ok) {
                const html = await resp.text();
                if (html && html.length > 500) {
                  pages[key] = { html, url: resp.url || targetUrl };
                }
              }
            } catch {
              // Skip individual module if unavailable
            }
          })
        );

        return { pages, currentUrl, currentHtml };
      },
    });

    const extracted = results?.[0]?.result;
    if (!extracted) {
      throw new Error("No se pudieron leer los datos de la pestaña actual.");
    }

    const hasAnyPage = extracted.pages && Object.keys(extracted.pages).length > 0;
    const payloadToSend = hasAnyPage
      ? { pages: extracted.pages, syncToken: token }
      : { html: extracted.currentHtml, sourceUrl: extracted.currentUrl, syncToken: token };

    const res = await fetch(apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Sync-Token": token,
      },
      body: JSON.stringify(payloadToSend),
    });

    const data = await res.json();

    if (!data.ok) {
      throw new Error(data.message || "Error al procesar los datos en O&M Mobile.");
    }

    const resolvedId = data.syncId || data.data?.student?.matricula?.toUpperCase() || token;
    if (resolvedId) {
      syncTokenInput.value = resolvedId;
      await chrome.storage.local.set({ oymSyncToken: resolvedId });
    }

    const finalAppUrl = `${serverUrl}/?synced=1&token=${encodeURIComponent(resolvedId)}`;
    const studentName = data.data?.student?.firstName || "Estudiante";
    const coursesCount = data.data?.courses?.length ?? 0;
    const assignmentsCount = data.data?.assignments?.length ?? 0;
    const gradesCount = data.data?.grades?.length ?? 0;
    const gpa = data.data?.academic?.gpa ? data.data.academic.gpa.toFixed(2) : "—";
    const syncedCount = data.data?.debug?.syncedPages?.length ?? 1;

    setStatus(
      "ok",
      `¡Listo ${studentName} (${resolvedId})! (${syncedCount} módulos · ${coursesCount} materias · ${assignmentsCount} asignaciones · ${gradesCount} notas · Índice ${gpa}).`
    );

    setTimeout(() => {
      chrome.tabs.create({ url: finalAppUrl });
    }, 550);
  } catch (err) {
    const msg =
      err instanceof Error
        ? err.message
        : `No se pudo conectar con ${serverUrl}. Verifica que el servidor esté encendido.`;
    setStatus("err", msg);
  } finally {
    syncBtn.disabled = false;
    syncBtn.textContent = "Sincronizar Todo con O&M Mobile";
  }
});

openAppBtn.addEventListener("click", async () => {
  const { token, serverUrl } = await saveSettings();
  chrome.tabs.create({ url: `${serverUrl}/?token=${encodeURIComponent(token)}` });
});

init();
