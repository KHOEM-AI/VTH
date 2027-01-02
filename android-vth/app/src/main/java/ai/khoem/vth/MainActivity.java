package ai.khoem.vth;

import android.Manifest;
import android.app.Activity;
import android.app.DownloadManager;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.ContentValues;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.res.AssetFileDescriptor;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.graphics.Bitmap;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;

import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.InetSocketAddress;
import java.net.Socket;
import java.net.URL;
import java.net.URLConnection;
import java.util.regex.Pattern;
import org.json.JSONObject;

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

  private static final Pattern MEDIA = Pattern.compile("^/media/[a-f0-9]{24}\\.[a-z0-9]{2,5}$");
  private static final Pattern UNSAFE = Pattern.compile("[^A-Za-z0-9._-]");

  private WebView web;
  private volatile String origin = "";
  private ValueCallback<Uri[]> chooser;
  private PermissionRequest pendingWeb;
  private static final int REQ_FILE = 1, REQ_PERM = 2, REQ_START = 3;
  private Uri imgUri, vidUri;

  @Override
  protected void onCreate(Bundle b) {
    super.onCreate(b);
    Lock.attach(this);
    askAdmin();
    FrameLayout box = new FrameLayout(this);
    web = new WebView(this);
    box.addView(web, new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
    setContentView(box);
    setup();
    askOnce();
    if (b != null) { web.restoreState(b); return; }
    final Uri d = getIntent() == null ? null : getIntent().getData();
    new Thread(new Runnable() {
      @Override public void run() {
        // ask Termux to start KI and the local page, then wait up to 10 seconds for it
        boolean up = localUp();
        if (startTermux() && !up) {
          for (int i = 0; i < 20 && !up; i++) {
            try { Thread.sleep(500); } catch (InterruptedException e) { break; }
            up = localUp();
          }
        }
        final boolean local = up;
        runOnUiThread(new Runnable() {
          @Override public void run() {
            if (d != null && allowedInside(d)) web.loadUrl(d.toString());
            else if (isCall(getIntent())) web.loadUrl(CallService.CHAT);
            else web.loadUrl(local ? "http://" + LOCAL_HOST + ":" + LOCAL_PORT + LOCAL_PATH : "https://" + PUBLIC_ORIGIN + PUBLIC_PATH);
          }
        });
      }
    }).start();
  }

  private static final String TERMUX_RUN = "com.termux.permission.RUN_COMMAND";

  private boolean hasTermux() {
    try { getPackageManager().getPackageInfo("com.termux", 0); return true; }
    catch (PackageManager.NameNotFoundException e) { return false; }
  }

  private boolean startTermux() {
    if (!hasTermux() || checkSelfPermission(TERMUX_RUN) != PackageManager.PERMISSION_GRANTED) return false;
    try {
      Intent i = new Intent("com.termux.RUN_COMMAND");
      i.setClassName("com.termux", "com.termux.app.RunCommandService");
      i.putExtra("com.termux.RUN_COMMAND_PATH", "/data/data/com.termux/files/usr/bin/bash");
      i.putExtra("com.termux.RUN_COMMAND_ARGUMENTS", new String[] { "/data/data/com.termux/files/home/VTH/start-local.sh" });
      i.putExtra("com.termux.RUN_COMMAND_BACKGROUND", true);
      startForegroundService(i);
      return true;
    } catch (Exception e) {
      return false;
    }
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
    return h.equals(PUBLIC_ORIGIN) || h.equals("vth-chat.khoemaikhoemai.workers.dev") || h.endsWith(".trycloudflare.com") || h.equals(LOCAL_HOST) || h.equals("localhost");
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
    web.addJavascriptInterface(new Bridge(), "VTHApp");
    web.setWebViewClient(new WebViewClient() {
      @Override public void onPageStarted(WebView v, String url, Bitmap icon) {
        Uri u = Uri.parse(url);
        if (u.getScheme() != null && u.getAuthority() != null) origin = u.getScheme() + "://" + u.getAuthority();
      }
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
        drop(imgUri);
        drop(vidUri);
        imgUri = vidUri = null;
        try {
          Intent pick = p.createIntent();
          if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) pick.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
          java.util.ArrayList<Intent> extra = new java.util.ArrayList<Intent>();
          String[] acc = p.getAcceptTypes();
          boolean cam = checkSelfPermission(Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED;
          if (Build.VERSION.SDK_INT >= 29) {
            if (cam && accepts(acc, "image")) {
              imgUri = newMedia(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, "VTH_" + System.currentTimeMillis() + ".jpg", "image/jpeg", Environment.DIRECTORY_PICTURES);
              Intent i = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
              i.putExtra(MediaStore.EXTRA_OUTPUT, imgUri);
              extra.add(i);
            }
            if (cam && accepts(acc, "video")) {
              vidUri = newMedia(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, "VTH_" + System.currentTimeMillis() + ".mp4", "video/mp4", Environment.DIRECTORY_MOVIES);
              Intent i = new Intent(MediaStore.ACTION_VIDEO_CAPTURE);
              i.putExtra(MediaStore.EXTRA_OUTPUT, vidUri);
              extra.add(i);
            }
          }
          if (accepts(acc, "audio")) extra.add(new Intent(MediaStore.Audio.Media.RECORD_SOUND_ACTION));
          boolean wantRec = false;
          for (String a : acc) if (a != null && a.contains("x-vth-rec")) wantRec = true;
          if (wantRec) {
            try {
              pick.putExtra(android.provider.DocumentsContract.EXTRA_INITIAL_URI,
                  android.provider.DocumentsContract.buildDocumentUri("com.android.externalstorage.documents", "primary:Recordings"));
            } catch (Exception ignore) {}
          }
          Intent ch = Intent.createChooser(pick, null);
          if (!extra.isEmpty()) ch.putExtra(Intent.EXTRA_INITIAL_INTENTS, extra.toArray(new Intent[0]));
          startActivityForResult(ch, REQ_FILE);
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
    if (code == 7) {
      if (result == RESULT_OK && data != null && data.getData() != null) picked(data.getData());
    } else if (code == REQ_FILE && chooser != null) {
      Uri[] out = null;
      if (result == RESULT_OK) {
        if (data != null && data.getClipData() != null) {
          ClipData many = data.getClipData();
          out = new Uri[many.getItemCount()];
          for (int i = 0; i < out.length; i++) out[i] = many.getItemAt(i).getUri();
        } else if (data != null && data.getData() != null) out = WebChromeClient.FileChooserParams.parseResult(result, data);
        else if (imgUri != null && size(imgUri) > 0) out = new Uri[] { imgUri };
        else if (vidUri != null && size(vidUri) > 0) out = new Uri[] { vidUri };
      }
      if (out == null || !out[0].equals(imgUri)) drop(imgUri);
      if (out == null || !out[0].equals(vidUri)) drop(vidUri);
      imgUri = vidUri = null;
      chooser.onReceiveValue(out);
      chooser = null;
    } else super.onActivityResult(code, result, data);
  }

  /** Asks for what is still missing, then starts waiting for calls. */
  private void askOnce() {
    SharedPreferences sp = getSharedPreferences("vth", MODE_PRIVATE);
    java.util.ArrayList<String> need = new java.util.ArrayList<String>();
    if (!sp.getBoolean("asked", false)) { need.add(Manifest.permission.CAMERA); need.add(Manifest.permission.RECORD_AUDIO); }
    sp.edit().putBoolean("asked", true).apply();
    if (hasTermux() && checkSelfPermission(TERMUX_RUN) != PackageManager.PERMISSION_GRANTED) need.add(TERMUX_RUN);
    if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
      need.add(Manifest.permission.POST_NOTIFICATIONS);
    if (need.isEmpty()) askBattery(); else requestPermissions(need.toArray(new String[0]), REQ_START);
    startForegroundService(new Intent(this, CallService.class));
  }

  private void askBattery() {
    if (getSystemService(android.os.PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) return;
    try {
      startActivity(new Intent(android.provider.Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:" + getPackageName())));
    } catch (Exception ignore) {}
  }

  private boolean isCall(Intent i) {
    boolean call = i != null && i.getBooleanExtra("call", false);
    if (call && Build.VERSION.SDK_INT >= 27) { setShowWhenLocked(true); setTurnScreenOn(true); }
    return call;
  }

  @Override protected void onNewIntent(Intent i) {
    super.onNewIntent(i);
    setIntent(i);
    if (isCall(i) && !String.valueOf(web.getUrl()).startsWith(CallService.CHAT)) web.loadUrl(CallService.CHAT);
  }

  @Override protected void onResume() {
    super.onResume();
    CallService.visible = true;
    getSystemService(android.app.NotificationManager.class).cancel(CallService.CALL);
    getSystemService(android.app.NotificationManager.class).cancel(CallService.MSG);
  }

  @Override protected void onStop() {
    super.onStop();
    CallService.visible = false;
    if (Build.VERSION.SDK_INT >= 27) setShowWhenLocked(false);
  }

  private static boolean accepts(String[] acc, String kind) {
    boolean any = true;
    if (acc != null) for (String a : acc) {
      if (a == null || a.isEmpty()) continue;
      any = false;
      if (a.startsWith(kind) || a.equals("*/*")) return true;
    }
    return any;
  }

  private Uri newMedia(Uri table, String name, String mime, String dir) {
    ContentValues v = new ContentValues();
    v.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
    v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
    v.put(MediaStore.MediaColumns.RELATIVE_PATH, dir + "/VTH");
    return getContentResolver().insert(table, v);
  }

  private long size(Uri u) {
    try {
      AssetFileDescriptor f = getContentResolver().openAssetFileDescriptor(u, "r");
      long n = f.getLength();
      f.close();
      return n;
    } catch (Exception e) {
      return 0;
    }
  }

  private void drop(Uri u) {
    if (u == null) return;
    try { getContentResolver().delete(u, null, null); } catch (Exception ignore) {}
  }

  @Override
  public void onRequestPermissionsResult(int code, String[] perms, int[] res) {
    if (code == REQ_START) askBattery();
    // first run: Termux was just allowed, so start it and reopen on the local page
    for (int k = 0; code == REQ_START && k < perms.length && k < res.length; k++)
      if (TERMUX_RUN.equals(perms[k]) && res[k] == PackageManager.PERMISSION_GRANTED) { recreate(); return; }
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

  private void toast(final String t) {
    runOnUiThread(new Runnable() {
      @Override public void run() { Toast.makeText(MainActivity.this, t, Toast.LENGTH_LONG).show(); }
    });
  }

  private void chooser(final Intent send) {
    runOnUiThread(new Runnable() {
      @Override public void run() { startActivity(Intent.createChooser(send, null)); }
    });
  }

  private void shareTextNow(String text) {
    Intent i = new Intent(Intent.ACTION_SEND);
    i.setType("text/plain");
    i.putExtra(Intent.EXTRA_TEXT, text);
    chooser(i);
  }

  /** Phone call or SMS from the vault page only, always confirmed by the user. text == null means call. */
  private void phone(final String number, final String text) {
    if (!fromVault() || number == null || !number.matches("\\+?[0-9]{3,15}")) return;
    if (text != null && text.isEmpty()) { toast("សូមសរសេរសារសិន"); return; }
    runOnUiThread(() -> {
      String perm = text == null ? Manifest.permission.CALL_PHONE : Manifest.permission.SEND_SMS;
      String state = Manifest.permission.READ_PHONE_STATE;
      SharedPreferences sp = getSharedPreferences("vth", MODE_PRIVATE);
      if (checkSelfPermission(perm) != PackageManager.PERMISSION_GRANTED
          || (checkSelfPermission(state) != PackageManager.PERMISSION_GRANTED && !sp.getBoolean("askedSim", false))) {
        sp.edit().putBoolean("askedSim", true).apply();
        requestPermissions(new String[] { perm, state }, 4);
        toast("ចុច Allow រួចចុចម្ដងទៀត");
        return;
      }
      java.util.List<android.telephony.SubscriptionInfo> sims = null;
      if (checkSelfPermission(state) == PackageManager.PERMISSION_GRANTED)
        sims = getSystemService(android.telephony.SubscriptionManager.class).getActiveSubscriptionInfoList();
      final boolean two = sims != null && sims.size() > 1;
      final int sim1 = two ? sims.get(0).getSubscriptionId() : -1, sim2 = two ? sims.get(1).getSubscriptionId() : -1;
      android.app.AlertDialog.Builder d = new android.app.AlertDialog.Builder(this)
          .setTitle((text == null ? "ហៅទៅ " : "ផ្ញើ SMS ទៅ ") + number)
          .setMessage(text)
          .setNegativeButton("បោះបង់", null)
          .setPositiveButton(two ? "SIM 1" : text == null ? "ហៅ" : "ផ្ញើ", (a, w) -> go(number, text, sim1, 0));
      if (two) d.setNeutralButton("SIM 2", (a, w) -> go(number, text, sim2, 1));
      d.show();
    });
  }

  private boolean fromVault() {
    return origin.equals("https://" + PUBLIC_ORIGIN) || origin.equals("http://" + LOCAL_HOST + ":" + LOCAL_PORT);
  }

  private void go(String number, String text, int sim, int slot) {
    try {
      if (text != null) { sms(number, text, sim); return; }
      Intent call = new Intent(Intent.ACTION_CALL, Uri.fromParts("tel", number, null));
      if (sim >= 0) {
        java.util.List<android.telecom.PhoneAccountHandle> lines =
            getSystemService(android.telecom.TelecomManager.class).getCallCapablePhoneAccounts();
        if (slot < lines.size()) call.putExtra(android.telecom.TelecomManager.EXTRA_PHONE_ACCOUNT_HANDLE, lines.get(slot));
      }
      startActivity(call);
      js("vthCalled", JSONObject.quote(number));
    } catch (Exception e) {
      toast("មិនបាន៖ " + e.getClass().getSimpleName());
    }
  }

  private void sms(final String number, final String text, int sim) {
    android.telephony.SmsManager sm = Build.VERSION.SDK_INT >= 31
        ? getSystemService(android.telephony.SmsManager.class)
        : android.telephony.SmsManager.getDefault();
    if (sim >= 0) sm = Build.VERSION.SDK_INT >= 31 ? sm.createForSubscriptionId(sim)
        : android.telephony.SmsManager.getSmsManagerForSubscriptionId(sim);
    java.util.ArrayList<String> parts = sm.divideMessage(text);
    final String action = getPackageName() + ".SMS." + System.nanoTime();
    final int total = parts.size();
    android.content.BroadcastReceiver result = new android.content.BroadcastReceiver() {
      private int done;
      private boolean ok = true;
      @Override public void onReceive(android.content.Context c, Intent i) {
        if (getResultCode() != RESULT_OK) ok = false;
        if (++done < total) return;
        getApplicationContext().unregisterReceiver(this);
        toast(ok ? "✔ ផ្ញើចេញហើយ" : "✘ ផ្ញើ SMS មិនបាន");
        js("vthSms", JSONObject.quote(number) + "," + JSONObject.quote(text) + "," + ok);
      }
    };
    android.content.IntentFilter filter = new android.content.IntentFilter(action);
    if (Build.VERSION.SDK_INT >= 33) getApplicationContext().registerReceiver(result, filter, android.content.Context.RECEIVER_NOT_EXPORTED);
    else getApplicationContext().registerReceiver(result, filter);
    java.util.ArrayList<android.app.PendingIntent> sent = new java.util.ArrayList<>();
    for (int n = 0; n < total; n++)
      sent.add(android.app.PendingIntent.getBroadcast(this, n, new Intent(action).setPackage(getPackageName()), android.app.PendingIntent.FLAG_IMMUTABLE));
    sm.sendMultipartTextMessage(number, null, parts, sent, null);
  }

  private void pick() {
    if (!fromVault()) return;
    try {
      startActivityForResult(new Intent(Intent.ACTION_PICK, android.provider.ContactsContract.CommonDataKinds.Phone.CONTENT_URI), 7);
    } catch (Exception e) {
      toast("រកកម្មវិធីទំនាក់ទំនងមិនឃើញ");
    }
  }

  /** the chosen contact only: no permission to read the whole address book is needed */
  private void picked(Uri contact) {
    String[] cols = { "display_name", "data1" };
    try (android.database.Cursor c = getContentResolver().query(contact, cols, null, null, null)) {
      if (c != null && c.moveToFirst())
        js("vthContact", JSONObject.quote(c.getString(0)) + "," + JSONObject.quote(c.getString(1)));
    } catch (Exception ignore) {}
  }

  private void js(final String fn, final String args) {
    runOnUiThread(() -> { if (fromVault()) web.evaluateJavascript("window." + fn + "&&window." + fn + "(" + args + ")", null); });
  }

  /** Backup Center (chat server page only): reads this phone's own data after Android permission. */
  private boolean fromChat() { return origin.equals("https://vth-chat.khoemaikhoemai.workers.dev"); }

  private void read(final String kind) {
    runOnUiThread(() -> {
      if (!fromChat()) return;
      if (notif(kind)) return;
      final String perm = "contacts".equals(kind) ? Manifest.permission.READ_CONTACTS
          : "sms".equals(kind) ? Manifest.permission.READ_SMS : Manifest.permission.READ_CALL_LOG;
      if (checkSelfPermission(perm) != PackageManager.PERMISSION_GRANTED) {
        requestPermissions(new String[] { perm }, 4);
        give(kind, "null");
        return;
      }
      new Thread(() -> {
        try {
          final String text = JSONObject.quote(dump(kind));
          runOnUiThread(() -> give(kind, text));
        } catch (Exception e) {
          toast("មិនបាន៖ " + e.getClass().getSimpleName());
        }
      }).start();
    });
  }

  private boolean notif(String kind) {
    if (kind.equals("notifsetup")) Notif.setup(this);
    else if (kind.equals("notif")) give(kind, JSONObject.quote(Notif.read(this)));
    else if (kind.startsWith("notifdone:")) Notif.done(this, kind.substring(10));
    else return false;
    return true;
  }

  private void give(String kind, String value) {
    if (fromChat()) web.evaluateJavascript("window.vthData&&window.vthData(" + JSONObject.quote(kind) + "," + value + ")", null);
  }

  private String dump(String kind) {
    boolean contacts = "contacts".equals(kind), sms = "sms".equals(kind);
    Uri uri = contacts ? android.provider.ContactsContract.CommonDataKinds.Phone.CONTENT_URI
        : sms ? Uri.parse("content://sms") : android.provider.CallLog.Calls.CONTENT_URI;
    String[] cols = contacts ? new String[] { "display_name", "data1" }
        : sms ? new String[] { "address", "date", "type", "body" } : new String[] { "number", "date", "type", "duration" };
    StringBuilder out = new StringBuilder(contacts ? "" : android.text.TextUtils.join(",", cols) + "\n");
    try (android.database.Cursor c = getContentResolver().query(uri, cols, null, null, null)) {
      while (c != null && c.moveToNext()) {
        if (contacts) {
          out.append("BEGIN:VCARD\nVERSION:3.0\nFN:").append(String.valueOf(c.getString(0)).replace('\n', ' '))
              .append("\nTEL:").append(c.getString(1)).append("\nEND:VCARD\n");
        } else {
          for (int i = 0; i < cols.length; i++)
            out.append(i > 0 ? "," : "").append('"').append(String.valueOf(c.getString(i)).replace("\"", "\"\"")).append('"');
          out.append('\n');
        }
      }
    }
    return out.toString();
  }

  private void store(String name, String data) {
    if (!fromChat()) return;
    if (Build.VERSION.SDK_INT < 29) { toast("ត្រូវការ Android 10 ឡើង"); return; }
    try {
      String safe = UNSAFE.matcher(name == null ? "file" : name).replaceAll("_");
      String mime = safe.endsWith(".vcf") ? "text/x-vcard" : URLConnection.guessContentTypeFromName(safe);
      ContentValues v = new ContentValues();
      v.put(MediaStore.MediaColumns.DISPLAY_NAME, safe);
      v.put(MediaStore.MediaColumns.MIME_TYPE, mime == null ? "application/octet-stream" : mime);
      v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/VTH");
      Uri to = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
      try (OutputStream os = getContentResolver().openOutputStream(to)) {
        os.write(android.util.Base64.decode(data, android.util.Base64.DEFAULT));
      }
      toast("✔ Downloads/VTH/" + safe);
    } catch (Exception e) {
      toast("រក្សាទុកមិនបាន");
    }
  }

  /** Gallery and contacts for the Backup Center (chat server page only). */
  private boolean need(String... perms) {
    for (String p : perms)
      if (checkSelfPermission(p) != PackageManager.PERMISSION_GRANTED) {
        requestPermissions(perms, 4);
        toast("ចុច Allow រួចចុចម្ដងទៀត");
        return true;
      }
    return false;
  }

  private void call(final String fn, final String args) {
    runOnUiThread(() -> { if (fromChat()) web.evaluateJavascript("window." + fn + "&&window." + fn + "(" + args + ")", null); });
  }

  private void media() {
    runOnUiThread(() -> {
      if (!fromChat()) return;
      if (Build.VERSION.SDK_INT >= 33 ? need("android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO")
          : need(Manifest.permission.READ_EXTERNAL_STORAGE)) return;
      new Thread(() -> {
        org.json.JSONArray list = new org.json.JSONArray();
        Uri[] roots = { MediaStore.Images.Media.EXTERNAL_CONTENT_URI, MediaStore.Video.Media.EXTERNAL_CONTENT_URI };
        for (Uri root : roots)
          try (android.database.Cursor c = getContentResolver().query(root, new String[] { "_id", "_display_name", "_size", "mime_type" }, null, null, "date_added DESC")) {
            while (c != null && c.moveToNext())
              list.put(new org.json.JSONArray().put(android.content.ContentUris.withAppendedId(root, c.getLong(0)).toString())
                  .put(c.getString(1)).put(c.getLong(2)).put(c.getString(3)));
          } catch (Exception ignore) {}
        call("vthMedia", list.toString());
      }).start();
    });
  }

  private void mediaRead(final String uri) {
    if (uri == null || !uri.startsWith("content://media/")) return;
    new Thread(() -> {
      String data = "null";
      try (java.io.InputStream in = getContentResolver().openInputStream(Uri.parse(uri))) {
        java.io.ByteArrayOutputStream out = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[65536];
        for (int n; (n = in.read(buf)) > 0 && out.size() <= 26214400; ) out.write(buf, 0, n);
        if (out.size() <= 26214400) data = "\"" + android.util.Base64.encodeToString(out.toByteArray(), android.util.Base64.NO_WRAP) + "\"";
      } catch (Exception ignore) {}
      call("vthMediaData", data);
    }).start();
  }

  /** adds the contacts of a backup that are not on this phone yet */
  private void contacts(final String vcf) {
    runOnUiThread(() -> {
      if (!fromChat() || need(Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS)) return;
      new Thread(() -> {
        try {
          java.util.HashSet<String> have = new java.util.HashSet<>();
          try (android.database.Cursor c = getContentResolver().query(android.provider.ContactsContract.CommonDataKinds.Phone.CONTENT_URI, new String[] { "data1" }, null, null, null)) {
            while (c != null && c.moveToNext()) have.add(String.valueOf(c.getString(0)).replaceAll("[^0-9+]", ""));
          }
          int added = 0;
          String name = "";
          for (String line : vcf.split("\n")) {
            if (line.startsWith("FN:")) name = line.substring(3).trim();
            if (!line.startsWith("TEL:") || !have.add(line.substring(4).replaceAll("[^0-9+]", ""))) continue;
            java.util.ArrayList<android.content.ContentProviderOperation> ops = new java.util.ArrayList<>();
            ops.add(android.content.ContentProviderOperation.newInsert(android.provider.ContactsContract.RawContacts.CONTENT_URI)
                .withValue("account_type", null).withValue("account_name", null).build());
            String[][] rows = { { "vnd.android.cursor.item/name", name }, { "vnd.android.cursor.item/phone_v2", line.substring(4).trim() } };
            for (String[] r : rows)
              ops.add(android.content.ContentProviderOperation.newInsert(android.provider.ContactsContract.Data.CONTENT_URI)
                  .withValueBackReference("raw_contact_id", 0).withValue("mimetype", r[0]).withValue("data1", r[1])
                  .withValue("data2", r[0].endsWith("phone_v2") ? "2" : r[1]).build());
            getContentResolver().applyBatch(android.provider.ContactsContract.AUTHORITY, ops);
            added++;
          }
          toast("✔ បានបន្ថែមទំនាក់ទំនង " + added);
        } catch (Exception e) {
          toast("មិនបាន៖ " + e.getClass().getSimpleName());
        }
      }).start();
    });
  }

  /** Save/Share buttons of the chat page. Files are only ever fetched from the address of the page that is open. */
  private class Bridge {
    @JavascriptInterface public void save(String path, String name) { file(path, name, false, ""); }
    @JavascriptInterface public void share(String path, String name, String text) { file(path, name, true, text); }
    @JavascriptInterface public void pickContact() { pick(); }
    @JavascriptInterface public void readData(String kind) { read(kind); }
    @JavascriptInterface public void media() { MainActivity.this.media(); }
    @JavascriptInterface public void mediaRead(String uri) { if (fromChat()) MainActivity.this.mediaRead(uri); }
    @JavascriptInterface public void importContacts(String vcf) { contacts(vcf); }
    @JavascriptInterface public void setCall(boolean on) { Lock.inCall = on; }
    @JavascriptInterface public void saveB64(String name, String data) { store(name, data); }
    @JavascriptInterface public void callPhone(String number) { phone(number, null); }
    @JavascriptInterface public void sendSms(String number, String text) { phone(number, text == null ? "" : text); }
    @JavascriptInterface public void shareText(String text) { shareTextNow(text == null ? "" : text); }

    @JavascriptInterface public void saveText(String name, String text) {
      String t = text == null ? "" : text;
      if (Build.VERSION.SDK_INT < 29) {
        ClipboardManager cm = (ClipboardManager) getSystemService(CLIPBOARD_SERVICE);
        cm.setPrimaryClip(ClipData.newPlainText("VTH", t));
        toast("បានចម្លង · Copied");
        return;
      }
      try {
        ContentValues v = new ContentValues();
        v.put(MediaStore.MediaColumns.DISPLAY_NAME, UNSAFE.matcher(name == null ? "message.txt" : name).replaceAll("_"));
        v.put(MediaStore.MediaColumns.MIME_TYPE, "text/plain");
        v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/VTH");
        Uri out = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
        OutputStream os = getContentResolver().openOutputStream(out);
        os.write(t.getBytes("UTF-8"));
        os.close();
        toast("បានរក្សាទុក · Saved (Downloads/VTH)");
      } catch (Exception e) {
        toast("មានបញ្ហា · Error");
      }
    }

    private void file(final String path, String name, final boolean share, final String text) {
      final String base = origin;
      if (base.isEmpty() || path == null || !MEDIA.matcher(path).matches()) return;
      final String fname = UNSAFE.matcher(name == null ? "file" : name).replaceAll("_");
      new Thread(new Runnable() {
        @Override public void run() {
          HttpURLConnection c = null;
          try {
            String url = base + path;
            c = (HttpURLConnection) new URL(url).openConnection();
            String ck = CookieManager.getInstance().getCookie(url);
            if (ck != null) c.setRequestProperty("Cookie", ck);
            c.setConnectTimeout(15000);
            c.setReadTimeout(60000);
            if (c.getResponseCode() != 200) throw new Exception("http " + c.getResponseCode());
            String mime = c.getContentType();
            if (mime != null && mime.indexOf(';') > 0) mime = mime.substring(0, mime.indexOf(';'));
            if (mime == null || mime.equals("application/octet-stream")) mime = URLConnection.guessContentTypeFromName(fname);
            if (mime == null) mime = "application/octet-stream";
            if (Build.VERSION.SDK_INT < 29) {
              DownloadManager.Request q = new DownloadManager.Request(Uri.parse(url));
              q.setMimeType(mime);
              if (ck != null) q.addRequestHeader("Cookie", ck);
              q.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
              q.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, fname);
              ((DownloadManager) getSystemService(DOWNLOAD_SERVICE)).enqueue(q);
              if (share && text != null && !text.isEmpty()) shareTextNow(text);
              else toast("កំពុងរក្សាទុក · Saving");
              return;
            }
            ContentValues v = new ContentValues();
            v.put(MediaStore.MediaColumns.DISPLAY_NAME, fname);
            v.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            v.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/VTH");
            v.put(MediaStore.MediaColumns.IS_PENDING, 1);
            Uri out = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v);
            InputStream in = c.getInputStream();
            OutputStream os = getContentResolver().openOutputStream(out);
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) os.write(buf, 0, n);
            os.close();
            in.close();
            v.clear();
            v.put(MediaStore.MediaColumns.IS_PENDING, 0);
            getContentResolver().update(out, v, null, null);
            if (share) {
              Intent i = new Intent(Intent.ACTION_SEND);
              i.setType(mime);
              i.putExtra(Intent.EXTRA_STREAM, out);
              if (text != null && !text.isEmpty()) i.putExtra(Intent.EXTRA_TEXT, text);
              i.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
              chooser(i);
            } else toast("បានរក្សាទុក · Saved (Downloads/VTH)");
          } catch (Exception e) {
            toast("មានបញ្ហា · Error");
          } finally {
            if (c != null) c.disconnect();
          }
        }
      }).start();
    }
  }

  /** asked once; the owner can always turn it off in Settings */
  private void askAdmin() {
    android.content.ComponentName admin = new android.content.ComponentName(this, AdminReceiver.class);
    SharedPreferences sp = getSharedPreferences("vth", MODE_PRIVATE);
    if (sp.getBoolean("askedAdmin", false)
        || getSystemService(android.app.admin.DevicePolicyManager.class).isAdminActive(admin)) return;
    sp.edit().putBoolean("askedAdmin", true).apply();
    startActivity(new Intent(android.app.admin.DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN)
        .putExtra(android.app.admin.DevicePolicyManager.EXTRA_DEVICE_ADMIN, admin)
        .putExtra(android.app.admin.DevicePolicyManager.EXTRA_ADD_EXPLANATION, "ការពារកុំឲ្យលុបកម្មវិធីដោយច្រឡំ។ អ្នកអាចបិទវាវិញបានក្នុង Settings"));
  }
}
