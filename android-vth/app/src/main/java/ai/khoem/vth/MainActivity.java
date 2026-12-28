package ai.khoem.vth;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.os.Environment;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;

import java.net.InetSocketAddress;
import java.net.Socket;

/**
 * VTH as an app: a full-screen window around the VTH page.
 * It opens the copy running on this phone (Termux, port 5177) when that is up, otherwise the published page.
 * Chat links (trycloudflare.com) and the VTH site stay inside the app; every other link opens in the browser.
 */
public class MainActivity extends Activity {
  private static final String LOCAL_HOST = "127.0.0.1";
  private static final int LOCAL_PORT = 5177;
  private static final String LOCAL_PATH = "/VTH/";
  private static final String PUBLIC_ORIGIN = "khoem-ai.github.io";
  private static final String PUBLIC_PATH = "/VTH/";

  private WebView web;
  private ValueCallback<Uri[]> chooser;
  private PermissionRequest pendingWeb;
  private static final int REQ_FILE = 1, REQ_PERM = 2;

  @Override
  protected void onCreate(Bundle b) {
    super.onCreate(b);
    FrameLayout box = new FrameLayout(this);
    web = new WebView(this);
    box.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    setContentView(box);
    setup();
    if (b != null) { web.restoreState(b); return; }
    final Uri d = getIntent() == null ? null : getIntent().getData();
    new Thread(new Runnable() {
      @Override public void run() {
        final boolean local = localUp();
        runOnUiThread(new Runnable() {
          @Override public void run() {
            if (d != null && allowedInside(d)) web.loadUrl(d.toString());
            else web.loadUrl(local ? "http://" + LOCAL_HOST + ":" + LOCAL_PORT + LOCAL_PATH : "https://" + PUBLIC_ORIGIN + PUBLIC_PATH);
          }
        });
      }
    }).start();
  }

  private static boolean localUp() {
    Socket s = new Socket();
    try {
      s.connect(new InetSocketAddress(LOCAL_HOST, LOCAL_PORT), 700);
      return true;
    } catch (Exception e) {
      return false;
    } finally {
      try { s.close(); } catch (Exception ignore) {}
    }
  }

  private static boolean allowedInside(Uri u) {
    String h = u.getHost() == null ? "" : u.getHost();
    String sc = u.getScheme() == null ? "" : u.getScheme();
    if (sc.equals("http")) return h.equals(LOCAL_HOST) || h.equals("localhost");
    if (!sc.equals("https")) return false;
    return h.equals(PUBLIC_ORIGIN) || h.endsWith(".trycloudflare.com") || h.equals(LOCAL_HOST) || h.equals("localhost");
  }

  private void setup() {
    WebSettings s = web.getSettings();
    s.setJavaScriptEnabled(true);
    s.setDomStorageEnabled(true);
    s.setAllowFileAccess(false);
    s.setAllowContentAccess(false);
    s.setMediaPlaybackRequiresUserGesture(false);
    s.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
    CookieManager.getInstance().setAcceptCookie(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
    web.setWebViewClient(new WebViewClient() {
      @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
        Uri u = r.getUrl();
        if (allowedInside(u)) return false;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u)); } catch (Exception ignore) {}
        return true;
      }
      @Override public void onReceivedError(WebView v, WebResourceRequest r, android.webkit.WebResourceError e) {
        if (r.isForMainFrame()) v.loadData("<meta name=viewport content='width=device-width'><body style='font-family:sans-serif;text-align:center;padding:40px;background:#0b1620;color:#eee'><p>មិនអាចភ្ជាប់បាន</p><p>Cannot connect</p><p>Open the app again when the network is back.</p>", "text/html", "UTF-8");
      }
    });
    web.setWebChromeClient(new WebChromeClient() {
      @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> cb, FileChooserParams p) {
        if (chooser != null) chooser.onReceiveValue(null);
        chooser = cb;
        try {
          startActivityForResult(p.createIntent(), REQ_FILE);
        } catch (Exception e) {
          chooser = null;
          return false;
        }
        return true;
      }
      @Override public void onPermissionRequest(final PermissionRequest r) {
        runOnUiThread(new Runnable() {
          @Override public void run() {
            java.util.ArrayList<String> need = new java.util.ArrayList<String>();
            for (String res : r.getResources()) {
              if (res.equals(PermissionRequest.RESOURCE_VIDEO_CAPTURE) && checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.CAMERA);
              if (res.equals(PermissionRequest.RESOURCE_AUDIO_CAPTURE) && checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) need.add(Manifest.permission.RECORD_AUDIO);
            }
            if (need.isEmpty()) { r.grant(r.getResources()); return; }
            pendingWeb = r;
            requestPermissions(need.toArray(new String[0]), REQ_PERM);
          }
        });
      }
    });
    web.setDownloadListener(new android.webkit.DownloadListener() {
      @Override public void onDownloadStart(String url, String ua, String cd, String mime, long len) {
        if (!url.startsWith("http")) return;
        try {
          DownloadManager.Request q = new DownloadManager.Request(Uri.parse(url));
          String name = android.webkit.URLUtil.guessFileName(url, cd, mime);
          q.setMimeType(mime);
          q.addRequestHeader("Cookie", CookieManager.getInstance().getCookie(url));
          q.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
          q.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, name);
          ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(q);
        } catch (Exception ignore) {}
      }
    });
  }

  @Override
  protected void onActivityResult(int code, int result, Intent data) {
    if (code == REQ_FILE && chooser != null) {
      chooser.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result, data));
      chooser = null;
    } else super.onActivityResult(code, result, data);
  }

  @Override
  public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
    if (code != REQ_PERM || pendingWeb == null) return;
    boolean ok = res.length > 0;
    for (int r : res) if (r != PackageManager.PERMISSION_GRANTED) ok = false;
    if (ok) pendingWeb.grant(pendingWeb.getResources()); else pendingWeb.deny();
    pendingWeb = null;
  }

  @Override
  public void onBackPressed() {
    if (web.canGoBack()) web.goBack(); else super.onBackPressed();
  }

  @Override
  protected void onSaveInstanceState(Bundle b) {
    super.onSaveInstanceState(b);
    web.saveState(b);
  }

  @Override
  protected void onPause() { super.onPause(); CookieManager.getInstance().flush(); }
}
