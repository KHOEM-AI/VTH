package ai.khoem.vth;

import android.app.*;
import android.content.*;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.os.*;
import android.webkit.CookieManager;
import java.io.*;
import java.net.*;
import org.json.JSONObject;

/** Asks the chat server every 8 seconds who is calling; also starts again after a reboot. */
public class CallService extends Service {
  static final String CHAT = "https://vth-chat.khoemaikhoemai.workers.dev/";
  static final int CALL = 2, MSG = 3;
  static volatile boolean visible;
  private volatile boolean running;
  private PowerManager.WakeLock lock;

  public static class Boot extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) {
      if (Intent.ACTION_BOOT_COMPLETED.equals(i.getAction())) c.startForegroundService(new Intent(c, CallService.class));
    }
  }

  @Override public IBinder onBind(Intent i) { return null; }

  @Override public int onStartCommand(Intent i, int flags, int id) {
    channels(this);
    Notification n = build("status", "រង់ចាំខល", false).setOngoing(true).build();
    if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
    else startForeground(1, n);
    if (!running) {
      running = true;
      lock = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "vth:call");
      lock.acquire();
      new Thread(this::loop).start();
    }
    return START_STICKY;
  }

  @Override public void onDestroy() {
    running = false;
    if (lock != null && lock.isHeld()) lock.release();
  }

  private Notification.Builder build(String channel, String title, boolean isCall) {
    return build(this, channel, title, isCall);
  }

  static Notification.Builder build(Context ctx, String channel, String title, boolean isCall) {
    Intent open = new Intent(ctx, MainActivity.class).putExtra("call", isCall)
        .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
    PendingIntent p = PendingIntent.getActivity(ctx, isCall ? 1 : 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    return new Notification.Builder(ctx, channel).setSmallIcon(R.drawable.ic).setContentTitle(title).setContentIntent(p);
  }

  private void loop() {
    while (running) {
      int wait = 8000;
      try {
        int code = check(this);
        status(code == 200 ? "✔ ភ្ជាប់បាន" : code == 401 ? "✘ មិនទាន់ចូលគណនី" : "✘ server " + code);
        if (code != 200) wait = 30000;
      } catch (Exception e) {
        status("✘ " + e.getClass().getSimpleName());
        wait = 15000;
      }
      try { Thread.sleep(wait); } catch (InterruptedException e) { return; }
    }
  }

  static void channels(Context ctx) {
    NotificationManager nm = ctx.getSystemService(NotificationManager.class);
    nm.createNotificationChannel(new NotificationChannel("status", "ស្ថានភាព", NotificationManager.IMPORTANCE_LOW));
    nm.createNotificationChannel(new NotificationChannel("msg", "សារថ្មី", NotificationManager.IMPORTANCE_HIGH));
    NotificationChannel call = new NotificationChannel("call2", "ខលចូល", NotificationManager.IMPORTANCE_HIGH);
    call.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
        new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).build());
    call.enableVibration(true);
    call.setVibrationPattern(new long[] { 0, 1500, 300, 1500, 300, 1500, 300 });
    call.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
    nm.createNotificationChannel(call);
  }

  /** asks the server who is calling or writing, and rings; returns the HTTP status */
  static synchronized int check(Context ctx) throws Exception {
    NotificationManager nm = ctx.getSystemService(NotificationManager.class);
    SharedPreferences sp = ctx.getSharedPreferences("vth", MODE_PRIVATE);
    String cookie = CookieManager.getInstance().getCookie(CHAT);
    HttpURLConnection c = open("caller", cookie);
    int code = c.getResponseCode();
    if (code == 200) {
      register(ctx, cookie);
      ByteArrayOutputStream out = new ByteArrayOutputStream();
      try (InputStream in = c.getInputStream()) {
        byte[] buf = new byte[1024];
        for (int k; (k = in.read(buf)) > 0; ) out.write(buf, 0, k);
      }
      JSONObject o = new JSONObject(out.toString("UTF-8"));
      if (o.has("id")) {
        Lock.ringing();
        if (o.optLong("t") != sp.getLong("rung", 0)) {
          sp.edit().putLong("rung", o.optLong("t")).apply();
          if (!visible) {
            Notification.Builder b = build(ctx, "call2", "📞 " + o.optString("from") + " កំពុងខល", true)
                .setContentText("ចុចដើម្បីទទួល").setCategory(Notification.CATEGORY_CALL).setTimeoutAfter(45000).setAutoCancel(true);
            b.setFullScreenIntent(build(ctx, "call2", "", true).build().contentIntent, true);
            Notification n = b.build();
            n.flags |= Notification.FLAG_INSISTENT;
            nm.notify(CALL, n);
            ringing(o.optString("id"), cookie);
          }
        }
      } else nm.cancel(CALL);
      if (o.optBoolean("react") && !visible) nm.notify(MSG, build(ctx, "msg", "មានគេផ្ញើអារម្មណ៍", false).setAutoCancel(true).build());
      if (o.has("last")) {
        long last = o.optLong("last"), old = sp.getLong("last", -1);
        if (last > old) {
          sp.edit().putLong("last", last).apply();
          if (old >= 0 && !visible) nm.notify(MSG, build(ctx, "msg", "មានសារថ្មី", false).setAutoCancel(true).build());
        }
      }
    }
    c.disconnect();
    return code;
  }

  /** tells the server this phone's Firebase address, once per sign-in */
  static void register(Context ctx, String cookie) {
    com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken().addOnSuccessListener(token -> {
      SharedPreferences sp = ctx.getSharedPreferences("vth", MODE_PRIVATE);
      String mark = token + "|" + cookie;
      if (mark.equals(sp.getString("fcm", ""))) return;
      new Thread(() -> {
        try {
          HttpURLConnection c = open("fcm", cookie);
          c.setRequestMethod("POST");
          c.setDoOutput(true);
          c.setRequestProperty("Content-Type", "application/json");
          try (OutputStream os = c.getOutputStream()) { os.write(new JSONObject().put("token", token).toString().getBytes("UTF-8")); }
          if (c.getResponseCode() == 200) sp.edit().putString("fcm", mark).apply();
          c.disconnect();
        } catch (Exception ignore) {}
      }).start();
    });
  }

  private void status(String text) {
    String at = new java.text.SimpleDateFormat("HH:mm:ss", java.util.Locale.US).format(new java.util.Date());
    getSystemService(NotificationManager.class).notify(1, build("status", "រង់ចាំខល " + text, false)
        .setContentText("ពិនិត្យចុងក្រោយ " + at).setOngoing(true).setOnlyAlertOnce(true).build());
  }

  private static HttpURLConnection open(String path, String cookie) throws Exception {
    HttpURLConnection c = (HttpURLConnection) new URL(CHAT + path).openConnection();
    if (cookie != null) c.setRequestProperty("Cookie", cookie);
    c.setConnectTimeout(10000);
    c.setReadTimeout(10000);
    return c;
  }

  /** tells the caller that this phone is now ringing */
  private static void ringing(String to, String cookie) {
    try {
      HttpURLConnection c = open("signal", cookie);
      c.setRequestMethod("POST");
      c.setDoOutput(true);
      c.setRequestProperty("Content-Type", "application/json");
      JSONObject body = new JSONObject().put("to", to).put("data", new JSONObject().put("ringing", true));
      try (OutputStream os = c.getOutputStream()) { os.write(body.toString().getBytes("UTF-8")); }
      c.getResponseCode();
      c.disconnect();
    } catch (Exception ignore) {}
  }
}
