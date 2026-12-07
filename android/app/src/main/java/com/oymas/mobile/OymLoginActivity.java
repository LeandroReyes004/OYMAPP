package com.oymas.mobile;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.graphics.Color;
import android.graphics.Typeface;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

public class OymLoginActivity extends AppCompatActivity {

    // Always start on O&M's official login portal (inicio.oymas.edu.do),
    // which redirects to lms2.oymas.edu.do/profile.php after login.
    private static final String START_URL = "https://inicio.oymas.edu.do/";

    private WebView webView;
    private TextView titleView;
    private TextView subtitleView;
    private Button syncButton;
    private ProgressBar progressBar;
    private volatile boolean isSyncing = false;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.parseColor("#0055A5"));

        // Top native toolbar
        LinearLayout toolbar = new LinearLayout(this);
        toolbar.setOrientation(LinearLayout.HORIZONTAL);
        toolbar.setGravity(Gravity.CENTER_VERTICAL);
        toolbar.setBackgroundColor(Color.parseColor("#0055A5"));
        int padH = dp(12);
        int padV = dp(8);
        toolbar.setPadding(padH, padV, padH, padV);

        Button closeBtn = new Button(this);
        closeBtn.setText("Cerrar");
        closeBtn.setAllCaps(false);
        closeBtn.setTextColor(Color.WHITE);
        closeBtn.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        closeBtn.setBackgroundColor(Color.TRANSPARENT);
        closeBtn.setOnClickListener(v -> {
            setResult(Activity.RESULT_CANCELED);
            finish();
        });

        LinearLayout titleBox = new LinearLayout(this);
        titleBox.setOrientation(LinearLayout.VERTICAL);
        titleBox.setGravity(Gravity.CENTER);
        titleBox.setLayoutParams(new LinearLayout.LayoutParams(
                0,
                LinearLayout.LayoutParams.WRAP_CONTENT,
                1f
        ));

        titleView = new TextView(this);
        titleView.setText("Inicia sesión en O&M");
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14);
        titleView.setTypeface(null, Typeface.BOLD);
        titleView.setGravity(Gravity.CENTER);

        subtitleView = new TextView(this);
        subtitleView.setText("inicio.oymas.edu.do");
        subtitleView.setTextColor(Color.parseColor("#DBEAFE"));
        subtitleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11);
        subtitleView.setGravity(Gravity.CENTER);

        titleBox.addView(titleView);
        titleBox.addView(subtitleView);

        syncButton = new Button(this);
        syncButton.setText("Sincronizar");
        syncButton.setAllCaps(false);
        syncButton.setTextColor(Color.WHITE);
        syncButton.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
        syncButton.setBackgroundColor(Color.parseColor("#0A84FF"));
        syncButton.setPadding(dp(12), dp(6), dp(12), dp(6));
        syncButton.setVisibility(View.INVISIBLE);
        syncButton.setOnClickListener(v -> triggerSync());

        toolbar.addView(closeBtn);
        toolbar.addView(titleBox);
        toolbar.addView(syncButton);

        // Progress bar
        progressBar = new ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal);
        progressBar.setMax(100);
        progressBar.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                dp(3)
        ));

        // WebView
        webView = new WebView(this);
        webView.setLayoutParams(new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
        ));

        root.addView(toolbar);
        root.addView(progressBar);
        root.addView(webView);

        setContentView(root);

        // Apply safe-area padding for status bar / cutouts
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets sys = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            v.setPadding(sys.left, sys.top, sys.right, sys.bottom);
            return insets;
        });

        configureWebView();
        webView.loadUrl(START_URL);
    }

    @SuppressLint("SetJavaScriptEnabled")
    private void configureWebView() {
        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setDatabaseEnabled(true);
        settings.setJavaScriptCanOpenWindowsAutomatically(true);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setLoadWithOverviewMode(true);
        settings.setUseWideViewPort(true);
        settings.setSupportZoom(true);
        settings.setBuiltInZoomControls(true);
        settings.setDisplayZoomControls(false);

        CookieManager cookieManager = CookieManager.getInstance();
        cookieManager.setAcceptCookie(true);
        cookieManager.setAcceptThirdPartyCookies(webView, true);

        webView.addJavascriptInterface(new OymNativeBridge(), "OymNativeBridge");

        webView.setWebChromeClient(new WebChromeClient() {
            @Override
            public void onProgressChanged(WebView view, int newProgress) {
                progressBar.setProgress(newProgress);
                progressBar.setVisibility(newProgress < 100 ? View.VISIBLE : View.GONE);
            }
        });

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                // Keep all O&M redirects (inicio.oymas.edu.do -> lms2.oymas.edu.do) inside this WebView
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url == null) return;

                CookieManager.getInstance().flush();

                String lower = url.toLowerCase();
                if (lower.contains("inicio.oymas.edu.do")) {
                    subtitleView.setText("inicio.oymas.edu.do");
                } else if (lower.contains("lms2.oymas.edu.do")) {
                    subtitleView.setText("lms2.oymas.edu.do");
                    syncButton.setVisibility(View.VISIBLE);
                    syncButton.setEnabled(true);

                    // Wait briefly for post-login cookies/DOM to settle on lms2.oymas.edu.do, then auto-sync
                    if (!isSyncing && !lower.contains("logout.php")) {
                        titleView.setText("Sesión detectada · Sincronizando...");
                        webView.postDelayed(() -> {
                            if (!isFinishing() && !isDestroyed() && !isSyncing) {
                                triggerSync();
                            }
                        }, 800);
                    }
                } else {
                    subtitleView.setText(url.replaceFirst("^https?://", ""));
                }
            }
        });
    }

    private void triggerSync() {
        if (isSyncing) return;
        isSyncing = true;
        runOnUiThread(() -> {
            titleView.setText("Sincronizando 7 módulos...");
            syncButton.setEnabled(false);
        });

        String collectorJs =
                "(async function() {" +
                "  try {" +
                "    const title = (document.title || '').toLowerCase();" +
                "    const htmlNow = document.documentElement.outerHTML || '';" +
                "    const host = (window.location.hostname || '').toLowerCase();" +
                "    if (!host.includes('lms2.oymas.edu.do')) {" +
                "      window.OymNativeBridge.onNotReady();" +
                "      return;" +
                "    }" +
                "    if (title.includes('just a moment') || htmlNow.toLowerCase().includes('cf-browser-verification')) {" +
                "      window.OymNativeBridge.onNotReady();" +
                "      return;" +
                "    }" +
                "    const origin = window.location.origin;" +
                "    const currentUrl = window.location.href;" +
                "    const normalizePath = (u) => { try { return new URL(u).pathname.replace(/\\/+$/, ''); } catch { return u; } };" +
                "    const currentPath = normalizePath(currentUrl);" +
                "    const targets = {" +
                "      profile: origin + '/profile.php'," +
                "      asignaturas: origin + '/asignaturas.php'," +
                "      assignments: origin + '/assignment.php'," +
                "      announcements: origin + '/anuncio.php'," +
                "      grades: origin + '/universidad/relacion-materias/'," +
                "      finance: origin + '/universidad/estado-financiero/'," +
                "      schedule: origin + '/universidad/horario-clases/'" +
                "    };" +
                "    const pages = {};" +
                "    await Promise.all(Object.entries(targets).map(async ([key, targetUrl]) => {" +
                "      if (normalizePath(targetUrl) === currentPath && htmlNow.length > 500) {" +
                "        pages[key] = { html: htmlNow, url: currentUrl };" +
                "        return;" +
                "      }" +
                "      try {" +
                "        const resp = await fetch(targetUrl, { method: 'GET', credentials: 'include' });" +
                "        if (resp.ok) {" +
                "          const text = await resp.text();" +
                "          if (text && text.length > 500 && !text.toLowerCase().includes('just a moment')) {" +
                "            pages[key] = { html: text, url: resp.url || targetUrl };" +
                "          }" +
                "        }" +
                "      } catch (e) {}" +
                "    }));" +
                "    if (Object.keys(pages).length === 0) {" +
                "      window.OymNativeBridge.onNotReady();" +
                "      return;" +
                "    }" +
                "    window.OymNativeBridge.onSyncComplete(JSON.stringify({ pages }));" +
                "  } catch (err) {" +
                "    window.OymNativeBridge.onSyncError(String(err));" +
                "  }" +
                "})();";

        webView.evaluateJavascript(collectorJs, null);
    }

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
                TypedValue.COMPLEX_UNIT_DIP,
                value,
                getResources().getDisplayMetrics()
        ));
    }

    @Override
    protected void onDestroy() {
        if (webView != null) {
            webView.destroy();
        }
        super.onDestroy();
    }

    private class OymNativeBridge {
        @JavascriptInterface
        public void onNotReady() {
            isSyncing = false;
            runOnUiThread(() -> {
                titleView.setText("Inicia sesión en O&M");
                syncButton.setEnabled(true);
            });
        }

        @JavascriptInterface
        public void onSyncComplete(String jsonPayload) {
            OymSyncHandoff.setPayload(jsonPayload);
            CookieManager.getInstance().flush();
            runOnUiThread(() -> {
                Intent data = new Intent();
                data.putExtra("status", "ok");
                setResult(Activity.RESULT_OK, data);
                finish();
            });
        }

        @JavascriptInterface
        public void onSyncError(String message) {
            isSyncing = false;
            runOnUiThread(() -> {
                titleView.setText("Reintenta pulsar Sincronizar");
                syncButton.setEnabled(true);
            });
        }
    }
}
