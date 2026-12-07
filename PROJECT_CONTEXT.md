# O&M Mobile (OYMAPP) — Documentación Interna y Contexto Técnico

> **Propósito de este documento:** Referencia completa de arquitectura, decisiones técnicas, parsers, flujos de sincronización y comandos del proyecto **O&M Mobile**. Si se abre un chat nuevo o entra otro desarrollador, leer este archivo evita tener que re-analizar todo el repositorio.

---

## 1. Resumen del Proyecto

- **Nombre:** O&M Mobile (`OYMAPP`)
- **Repositorio Git:** `https://github.com/LeandroReyes004/OYMAPP.git` (rama `main`)
- **URL Producción (Vercel):** `https://oymapp.vercel.app`
- **Objetivo:** Cliente móvil PWA estilo iOS (y empaquetado Android APK) para consultar de forma rápida, limpia y offline los datos académicos del portal de la **Universidad Dominicana O&M** (`lms2.oymas.edu.do`).
- **Stack:**
  - **Framework:** Next.js 15 (App Router) + React 19 + TypeScript (estricto)
  - **Estilos e íconos:** Tailwind CSS v4 + `lucide-react`
  - **Parsing HTML (server-side):** `cheerio` en `/api/oymas`
  - **Persistencia nube / local:** Upstash Redis / Vercel KV (REST API sin SDK extra) + `.oym-cache.json` local + `localStorage` + Service Worker (`public/sw.js`)
  - **App Android:** Capacitor 8 (`com.oymas.mobile`)

---

## 2. Mapa de Archivos del Proyecto

| Archivo / Carpeta | Responsabilidad |
| :--- | :--- |
| `app/page.tsx` | Interfaz completa mobile-first (`max-w-[440px]`), modo claro/oscuro, 4 pestañas (`Inicio`, `Horario`, `Notas`, `Perfil`), modales (`Finanzas`, `Asignatura/Asignaciones`, `Videoconferencias`, `Anuncios`, `Bookmarklet`, `Cambiar conexión`) y caché offline en `localStorage`. |
| `app/api/oymas/route.ts` | API Route (`GET`, `POST`, `DELETE`, `OPTIONS`) con CORS habilitado y los **8 parsers de Cheerio** para los módulos reales de `lms2.oymas.edu.do`. |
| `lib/sessionStore.ts` | Almacén multiusuario aislado por `syncToken` (matrícula). Usa Upstash Redis / Vercel KV si existen variables de entorno (`UPSTASH_REDIS_REST_*` o `KV_REST_API_*`, TTL 30 días), con fallback local a `.oym-cache.json` (ignorado en Git). |
| `types/oymas.ts` | Contratos TypeScript de todo el sistema (`OymasDashboardData`, `CourseItem`, `AssignmentItem`, `ConferenceItem`, `AnnouncementItem`, `PendingCourseItem`, `GradeItem`, `FinancialSummary`, `OymasSyncPages`, etc.). |
| `lib/mockData.ts` | Datos realistas de respaldo para **Modo Demo** (`POST /api/oymas` con `{ demo: true }`). |
| `app/layout.tsx` & `app/globals.css` | Metadata PWA iOS (`appleWebApp`, `viewportFit: cover`), íconos y configuración Tailwind v4 con `@custom-variant dark`. |
| `public/manifest.json`, `public/sw.js`, `public/icon-*.png`, `public/apple-touch-icon.png` | Configuración PWA instalable en Safari iOS / Chrome Android y Service Worker network-first (excluye `/api/` y `/downloads/`). |
| `public/downloads/oym-mobile.apk` | APK Android compilado (`4.28 MB`) descargable directamente desde `/downloads/oym-mobile.apk`. |
| `chrome-extension/` | Extensión Manifest V3 (**O&M Mobile Sync**) para sincronizar los 8 módulos en 1 clic desde Chrome en PC (`manifest.json`, `popup.html`, `popup.js`). |
| `capacitor.config.json` & `android/` | Proyecto nativo Android (Capacitor 8, `appId: "com.oymas.mobile"`) con íconos nativos O&M. Apunta a `https://oymapp.vercel.app`. |
| `mobile-web/index.html` | Pantalla fallback mínima de Capacitor si no hay red en el primer arranque. |
| `.env.example` | Plantilla de variables para Upstash Redis / Vercel KV. |

---

## 3. Hallazgos Técnicos Críticos del Portal O&M (No Repetir Pruebas Fallidas)

### 3.1 Dos subdominios distintos
- **Login:** `https://inicio.oymas.edu.do/` (protegido por **Cloudflare Turnstile**: *"Validando integridad"*).
- **Portal LMS (ya autenticado):** `https://lms2.oymas.edu.do/profile.php`.

### 3.2 Qué NO funciona (y por qué)
1. **`fetch` desde Node.js con Cookie copiada:** devuelve **`HTTP 403`** porque Cloudflare valida huella TLS/JA3 y contexto de navegador contra `cf_clearance`.
2. **WebView incrustado de Android (`OymLoginActivity`):** Cloudflare Turnstile rechaza el WebView incrustado (*"Problema para validar"*) y al intentar loguearse el portal devuelve a `inicio.oymas.edu.do`. *(El código Java quedó en `android/` solo como referencia, pero el botón en la UI fue retirado).*
3. **Redirigir del APK a Chrome externo:** Android aísla completamente las cookies entre Chrome y el APK; sin OAuth oficial de la O&M, Chrome no puede devolver la sesión al APK.

### 3.3 La solución que SÍ funciona al 100% (Probada en producción)
1. **En celular (iPhone Safari / Android Chrome — SIN PC ni extensión):**
   - **Bookmarklet Universal (`Sync O&M`):** generado en `buildBookmarkletCode()` dentro de `app/page.tsx`.
   - El estudiante inicia sesión normalmente en `inicio.oymas.edu.do` en Safari/Chrome real (Cloudflare pasa siempre).
   - Al entrar a `lms2.oymas.edu.do/profile.php`, toca su favorito **`Sync O&M`**.
   - El Bookmarklet hace `fetch(..., { credentials: 'include' })` same-origin sobre los **8 módulos**, envía `{ pages }` por `POST` a `https://oymapp.vercel.app/api/oymas`, recibe `{ ok: true, syncId: "<MATRICULA>" }` y redirige automáticamente a `/?synced=1&token=<MATRICULA>`.
2. **En PC (Chrome):**
   - Extensión **O&M Mobile Sync** (`chrome-extension/`): mismo colector de 8 módulos en 1 clic, guarda automáticamente la matrícula devuelta (`syncId`) y la URL del servidor en `chrome.storage.local`.

### 3.4 Identidad Multiusuario Estable por Matrícula
- **Clave de almacenamiento:** la **matrícula oficial** del estudiante en mayúsculas (ej. `23-SISN-8-004`), extraída automáticamente en el backend (`resolveCanonicalSyncId` en `app/api/oymas/route.ts`).
- **Ventaja:** no se generan códigos aleatorios nuevos por dispositivo; el estudiante solo escribe su matrícula una vez en su iPhone, Android APK o PC y el Bookmarklet es 100% universal para cualquier compañero de la O&M.
- **Almacenamiento en Redis:** clave `oym:sync:<MATRICULA>` usando comandos JSON REST de Upstash (`["SET", key, json, "EX", 2592000]`, `["GET", key]`, `["DEL", key]`), compatible con `UPSTASH_REDIS_REST_*` y `KV_REST_API_*`.

---

## 4. Los 8 Módulos Mapeados de `lms2.oymas.edu.do`

| # | Ruta en `lms2.oymas.edu.do` | Parser en `route.ts` | Datos extraídos y detalles clave del DOM |
| :-: | :--- | :--- | :--- |
| 1 | `/profile.php` | `parseProfileHtml` | Nombre completo (`Nombres` + `Apellidos`), matrícula (regex `\d{2}-[a-z]{3,5}-\d-\d{3,4}`), carrera (DOM + inferencia automática por prefijo de matrícula O&M en `inferCareerFromMatricula`), tabla de materias activas (`#. \| Código \| Asignatura \| Crédito \| Profesor`), pestañas `#pills-campaign` / `#pills-packages` y enlaces `.php`. |
| 2 | `/asignaturas.php` | `parseAsignaturasPageHtml` | Período activo real (ej. `Septiembre/Diciembre 2026/3`), sección real de cada materia (`Sec. 0810`, `Sec. 01010`) y enlace directo al aula (`/go-to-asignatura.php?h=...`). |
| 3 | `/assignment.php` | `parseAssignmentsPageHtml` + `attachAssignmentsToCourses` | Asignaciones activas (`Fecha de entrega: MM-DD-YYYY`, puntuación, materia, profesor, sección). Calcula estado (`Vence hoy`, `Vence mañana`, `Faltan X días`, `Finalizó...`) y las vincula a cada materia + enlace del aula. |
| 4 | `/conferencia/` | `parseConferencesPageHtml` + `attachConferencesToCourses` | Videoconferencias (`Fecha del encuentro` en formato explícito **`DD-MM-YYYY`**, `Hora programada` convertida de 24h a 12h, `Duración`, enlace de **"Ir a la conferencia"**). Se asocian a cada materia y al modal global de cámara. |
| 5 | `/anuncio.php` | `parseAnnouncementsPageHtml` | Avisos/anuncios recientes de la universidad mostrados en la campanita del header. |
| 6 | `/universidad/relacion-materias/` | `parseGradesPageHtml` | `Índice Acumulado`, `Créditos Aprobados`, `Último nivel cursado`, historial completo (`Código \| Asignaturas \| Créditos \| Sección \| Periodo \| CF`) y tabla lateral derecha **`Asignaturas sin cursar`** (`pendingCourses`). |
| 7 | `/universidad/estado-financiero/` | `parseFinancePageHtml` | Cargos pendientes (`RD$`, `Recargo: RD$...`, `Fecha de vencimiento: MM/DD/YYYY`, `Periodo de la deuda`). **Importante:** ignora filas de resumen (`Total Matrícula` / `Rd$ ...`) para evitar doble suma, y distingue `Recargo` vs `Vigente`. |
| 8 | `/universidad/horario-clases/` | `parseSchedulePageHtml` | Horario semanal si existen clases inscritas o el aviso oficial del período (*"Usted no tiene asignaturas inscritas en este período."*). |

> **Cuidado con formatos de fecha de la O&M:**
> - `assignment.php` y `estado-financiero/` usan **`MM-DD-YYYY`** (`12-07-2026`, `09/30/2026`).
> - `/conferencia/` usa **`DD-MM-YYYY`** (`07-12-2026`, `08-12-2026`). Ambos parsers ya respetan su formato específico.

---

## 5. Decisiones de UI / UX Implementadas

- **Pantalla `Inicio` limpia:**
  - Header con saludo, matrícula, período real, indicador **En vivo / Demo** y 4 botones: **Videoconferencias** (cámara con pulso verde si hay reunión hoy), **Anuncios** (campanita), **Actualizar (↻)** y **Modo Oscuro/Claro**.
  - Tarjeta azul superior: solo **Estudiante Activo**, **Nivel**, nombre, **carrera detectada**, materias activas y créditos aprobados *(sin etiquetas técnicas `.php`)*.
  - Grid 2 columnas: **Índice Acum.** (abre `Notas`) y **Finanzas** (abre modal dedicado **Estado de Cuenta y Pagos**; la lista de pagos NO se muestra inline en `Inicio`).
  - **Materias Activas:** cada tarjeta muestra sección real, créditos, profesor, franja de videoconferencia y/o asignación próxima. Al tocar la materia abre su modal con reuniones (**Ir a la conferencia**), asignaciones y acceso directo al aula.
- **Pestaña `Notas`:**
  - Agrupada por cuatrimestre (`MAY–AGO 2026 [2026/2]`, etc.), mostrando **solo los últimos 2 cuatrimestres por defecto** (`Últimos 2`) para evitar scroll largo.
  - Barra horizontal de filtros con flechas **`‹` / `›`**, scroll horizontal con rueda del mouse, auto-centrado al clic, pill **`Por cursar (X)`** y botón **"Ver historial anterior"**.
- **Pestaña `Perfil`:**
  - Datos del estudiante, **Sincronizar desde celular (Bookmarklet)**, **Apariencia**, **ID vinculado (Matrícula)**, **Cambiar código / Modo Demo**, **Mapeo Técnico (Debug)** (movido aquí para no ensuciar `Inicio`), **Descargar App Android (.apk)** (oculto cuando ya estás dentro del APK) y **Cerrar sesión**.

---

## 6. Compilación de Android APK (Capacitor 8)

### Reglas y detalles del entorno Windows
- **Paquete Java:** `com.oymas.mobile` *(no usar `do.*` porque `do` es palabra reservada en Java)*.
- **JDK requerido:** Capacitor 8 requiere **JDK 21**. En esta PC está instalado en el JBR de Android Studio:
  `C:\Program Files\Android\Android Studio\jbr`
- **Android SDK:** `C:\Users\leandro.reyes\AppData\Local\Android\Sdk` (configurado en `android/local.properties`, ignorado en Git).
- **Actualizaciones sin reinstalar APK:** como `capacitor.config.json` apunta a `server.url = "https://oymapp.vercel.app"`, cualquier cambio de UI o API desplegado en Vercel se refleja automáticamente al abrir el APK. Solo hace falta recompilar el `.apk` si cambian archivos nativos en `android/` o la URL del servidor.

### Comando para recompilar el APK y actualizar el enlace de descarga
```powershell
$env:JAVA_HOME = "C:\Program Files\Android\Android Studio\jbr"
Set-Location android
.\gradlew.bat assembleDebug --no-daemon
Set-Location ..
Copy-Item -Force "android\app\build\outputs\apk\debug\app-debug.apk" "public\downloads\oym-mobile.apk"
```

---

## 7. Comandos Diarios del Proyecto

```powershell
# Desarrollo local
npm run dev

# Verificar TypeScript sin compilar
npm run typecheck

# Build de producción (igual que Vercel)
npm run build

# Publicar cambios a GitHub (dispara deploy automático en Vercel)
git add .
git commit -m "descripcion del cambio"
git push
```

---

## 8. Roadmap / Mejoras Futuras Opcionales

1. **Seguridad multiusuario pública (PIN de 4 dígitos):** agregar un PIN personal opcional por matrícula para evitar que un tercero pueda consultar datos escribiendo solo la matrícula de otra persona si la app se abre a toda la universidad.
2. **Validación de `horario-clases/` con materias inscritas:** cuando inicie el período `2027/1` y haya clases inscritas en `/universidad/horario-clases/`, verificar los selectores exactos de la tabla de días/horas/aulas para alimentar la tarjeta de **Próxima clase del día** en vivo.
3. **API / OAuth oficial O&M:** si se presenta el proyecto ante TI de la O&M (o en *Proyecto Emprendedor II*), reemplazar el Bookmarklet por login OAuth oficial de la universidad.
