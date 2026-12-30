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
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** 화면은 assets/index.html, 여기서는 인터넷 요청·외부 링크·복사만 담당한다. */
public class MainActivity extends Activity {
    // 기본 브랜치에 반영하면 GitHub Pages 에 게시되고, 앱은 다음 실행 때 그 화면을 받아 쓴다.
    private static final String REMOTE =
            "https://emerald3326-oss.github.io/stock-android/assets/index.html";
    private WebView web;
    private final ExecutorService pool = Executors.newFixedThreadPool(4);

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true); // 받아 둔 화면 파일을 열기 위해 필요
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
        pool.execute(new Runnable() {
            public void run() {
                final String page = page();
                runOnUiThread(new Runnable() {
                    public void run() {
                        if (!isDestroyed()) web.loadUrl(page);
                    }
                });
            }
        });
    }

    @Override
    protected void onDestroy() {
        pool.shutdownNow();
        web.destroy();
        super.onDestroy();
    }

    /** 최신 화면 → 지난번에 받은 화면 → 설치할 때 들어 있던 화면 */
    private String page() {
        File saved = new File(getFilesDir(), "index.html");
        try {
            String html = download(new URL(REMOTE));
            if (html.contains("<meta name=\"app\" content=\"my-stock-note\">") && html.trim().endsWith("</html>")) {
                File temp = new File(getFilesDir(), "index.tmp");
                try (FileOutputStream out = new FileOutputStream(temp)) {
                    out.write(html.getBytes("UTF-8"));
                }
                temp.renameTo(saved);
            }
        } catch (Exception ignored) {
            // 인터넷이 없으면 저장된 화면 사용
        }
        return saved.exists() ? Uri.fromFile(saved).toString() : "file:///android_asset/index.html";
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
                || !(host.equals("query1.finance.yahoo.com") || host.equals("news.google.com") || host.equals("ac.stock.naver.com") || host.equals("polling.finance.naver.com"))) {
            throw new SecurityException("허용되지 않은 주소");
        }
        return download(url);
    }

    private static String download(URL url) throws Exception {
        HttpURLConnection c = (HttpURLConnection) url.openConnection();
        c.setConnectTimeout(5000);
        c.setReadTimeout(10000);
        c.setUseCaches(false);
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
