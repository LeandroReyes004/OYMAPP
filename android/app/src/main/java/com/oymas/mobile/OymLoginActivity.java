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

    private static final String START_URL = "https://lms2.oymas.edu.do/profile.php";

    private WebView webView;
    private TextView titleView;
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
        int padV = dp(10);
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

        titleView = new TextView(this);
        titleView.setText("Inicia sesión en O&M");
        titleView.setTextColor(Color.WHITE);
        titleView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        titleView.setTypeface(null, Typeface.BOLD);
        titleView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams titleParams = new LinearLayout.LayoutParams(
                0,
                LinearLayout.LayoutParams.WRAP_CONTENT,
                1f
        );
        titleView.setLayoutParams(titleParams);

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
        toolbar.addView(titleView);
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
                return false;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                super.onPageFinished(view, url);
                if (url == null) return;

                boolean onLms = url.toLowerCase().contains("lms2.oymas.edu.do");
                if (onLms) {
                    syncButton.setVisibility(View.VISIBLE);
                }

                // Automatically sync once the student finishes logging in and lands on profile.php
                if (!isSyncing && url.toLowerCase().contains("lms2.oymas.edu.do/profile.php")) {
                    triggerSync();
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
                "    if (title.includes('just a moment') || htmlNow.toLowerCase().includes('cf-browser-verification')) {" +
                "      window.OymNativeBridge.onNotReady();" +
                "      return;" +
                "    }" +
                "    if (!htmlNow.includes('asignaturas.php') && !htmlNow.includes('logout.php') && !htmlNow.includes('profile.php')) {" +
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
                "      if (normalizePath(targetUrl) === currentPath) {" +
                "        pages[key] = { html: htmlNow, url: currentUrl };" +
                "        return;" +
                "      }" +
                "      try {" +
                "        const resp = await fetch(targetUrl, { method: 'GET', credentials: 'include' });" +
                "        if (resp.ok) {" +
                "          const text = await resp.text();" +
                "          if (text && text.length > 500) {" +
                "            pages[key] = { html: text, url: resp.url || targetUrl };" +
                "          }" +
                "        }" +
                "      } catch (e) {}" +
                "    }));" +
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
                titleView.setText("Error · Reintenta sincronizar");
                syncButton.setEnabled(true);
            });
        }
    }
}
