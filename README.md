# O&M Mobile (OYMAPP)

Cliente móvil **PWA** moderno con estética nativa de iOS para el portal académico de la **Universidad Dominicana O&M** (`lms2.oymas.edu.do`), construido con **Next.js (App Router)**, **TypeScript**, **Tailwind CSS** y **Cheerio**.

## Funcionalidades
- **Dashboard mobile-first (`Inicio`):** saludo contextual, matrícula, período activo, índice acumulado, tarjeta resumen de finanzas (tocar para abrir desglose completo de cuotas y recargos), **Materias Activas** con sección real y alerta de asignaciones próximas a vencer, más campanita de **Anuncios**.
- **Asignaciones con acceso directo al aula:** al tocar cualquier materia se ven sus tareas, fecha de entrega, cuenta regresiva y enlace directo al aula en O&M+.
- **Calificaciones y Récord (`Notas`):** índice acumulado, progreso del pensum, materias agrupadas por cuatrimestre (muestra los últimos 2 por defecto + filtros rápidos + sección **`Por cursar`**).
- **Horario (`Horario`):** vista semanal por día y avisos oficiales del período.
- **Multiusuario privado:** cada estudiante tiene un **Código de Vinculación (`OYM-XXXX-XXXX`)** aislado; nunca se guardan contraseñas de la O&M.
- **PWA instalable + caché offline:** íconos PNG, `apple-touch-icon`, `manifest.json` y Service Worker (`public/sw.js`).

---

## Desarrollo Local

```powershell
npm install
npm run dev
```

Abre `http://localhost:3000`.

---

## Sincronización en 1 Clic (Extensión de Chrome)
1. Abre `chrome://extensions` y activa **Modo de desarrollador**.
2. Pulsa **Cargar descomprimida** y selecciona la carpeta `chrome-extension/`.
3. Inicia sesión normalmente en `https://lms2.oymas.edu.do/profile.php`.
4. Abre **O&M Mobile Sync**, verifica tu **Código Privado** (`OYM-XXXX-XXXX`) y la URL del servidor (`http://localhost:3000` o tu URL de Vercel), y pulsa **"Sincronizar Todo con O&M Mobile"**.

---

## Publicar para iPhone / Web (Vercel + Upstash Redis gratis)
1. Importa este repositorio en [Vercel](https://vercel.com).
2. Crea una base de datos gratuita en [Upstash Redis](https://upstash.com) y agrega las variables de `.env.example` en Vercel:
   - `UPSTASH_REDIS_REST_URL`
   - `UPSTASH_REDIS_REST_TOKEN`
3. En iPhone: abre tu URL en **Safari → Compartir → Agregar a pantalla de inicio**, pega tu **Código Privado** y listo.

---

## Empaquetar para Android (Capacitor)
Requiere Android Studio + JDK instalados en tu PC:

```powershell
npm install @capacitor/core @capacitor/cli @capacitor/android
npx cap add android
npx cap sync android
npx cap open android
```

Actualiza `server.url` en `capacitor.config.json` con tu URL publicada en Vercel antes de compilar el `.apk`.
