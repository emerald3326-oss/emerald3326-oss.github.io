package kr.mystock.note;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** 화면은 assets/index.html, 여기서는 인터넷 요청·외부 링크·복사만 담당한다. */
public class MainActivity extends Activity {
    private WebView web;
    private final ExecutorService pool = Executors.newFixedThreadPool(4);

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        web.setWebChromeClient(new WebChromeClient());
        web.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                open(url); // 앱 안에서는 다른 페이지를 열지 않는다
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Android");
        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    @Override
    protected void onDestroy() {
        pool.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    private void open(String url) {
        if (!url.startsWith("https://")) return;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
        } catch (ActivityNotFoundException ignored) {
        }
    }

    private void reply(final String id, final boolean ok, final String body) {
        runOnUiThread(new Runnable() {
            public void run() {
                web.evaluateJavascript("onHttp(" + JSONObject.quote(id) + "," + ok + "," + JSONObject.quote(body) + ")", null);
            }
        });
    }

    private static String fetch(String address) throws Exception {
        URL url = new URL(address);
        String host = url.getHost();
        if (!url.getProtocol().equals("https")
                || !(host.equals("query1.finance.yahoo.com") || host.equals("news.google.com") || host.equals("ac.stock.naver.com"))) {
            throw new SecurityException("허용되지 않은 주소");
        }
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(10000);
        c.setReadTimeout(15000);
        c.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android) MyStockNote");
        try {
            if (c.getResponseCode() != 200) throw new Exception("HTTP " + c.getResponseCode());
            InputStream in = c.getInputStream();
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            for (int n; (n = in.read(buf)) > 0; ) out.write(buf, 0, n);
            return out.toString("UTF-8");
        } finally {
            c.disconnect();
        }
    }

    private class Bridge {
        @JavascriptInterface
        public void get(final String id, final String address) {
            pool.execute(new Runnable() {
                public void run() {
                    try {
                        reply(id, true, fetch(address));
                    } catch (Exception e) {
                        reply(id, false, String.valueOf(e.getMessage()));
                    }
                }
            });
        }

        @JavascriptInterface
        public void open(String url) {
            MainActivity.this.open(url);
        }

        @JavascriptInterface
        public void copy(final String text) {
            ClipboardManager cb = (ClipboardManager) getSystemService(Context.CLIPBOARD_SERVICE);
            cb.setPrimaryClip(ClipData.newPlainText("질문", text));
        }
    }
}
