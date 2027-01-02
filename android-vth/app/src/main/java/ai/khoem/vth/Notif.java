package ai.khoem.vth;

import android.app.*;
import android.content.*;
import android.os.*;
import android.security.keystore.*;
import android.service.notification.*;
import android.util.Base64;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.KeyStore;
import java.util.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import org.json.*;

/** Keeps new chat messages from the apps the owner ticked, encrypted until they are backed up. */
public class Notif extends NotificationListenerService {
  private static final String[] NAMES = { "Telegram", "WhatsApp", "Messenger", "Instagram", "LINE", "Viber", "Zalo", "WeChat", "Signal", "Messages", "Messenger Lite", "Facebook", "WhatsApp Business", "Telegram X", "TikTok", "TikTok Asia", "Discord", "Snapchat", "X", "KakaoTalk", "imo", "Teams", "Slack", "Samsung Messages" };
  private static final String[] PKGS = { "org.telegram.messenger", "com.whatsapp", "com.facebook.orca", "com.instagram.android",
      "jp.naver.line.android", "com.viber.voip", "com.zing.zalo", "com.tencent.mm", "org.thoughtcrime.securesms",
      "com.google.android.apps.messaging",
      "com.facebook.mlite",
      "com.facebook.katana",
      "com.whatsapp.w4b",
      "org.thunderdog.challegram",
      "com.zhiliaoapp.musically",
      "com.ss.android.ugc.trill",
      "com.discord",
      "com.snapchat.android",
      "com.twitter.android",
      "com.kakao.talk",
      "com.imo.android.imoim",
      "com.microsoft.teams",
      "com.Slack",
      "com.samsung.android.messaging" };
  private final Set<String> seen = new LinkedHashSet<>();

  @Override public void onNotificationPosted(StatusBarNotification s) {
    try {
      int app = Arrays.asList(PKGS).indexOf(s.getPackageName());
      if (app < 0 || !chosen(this).contains(s.getPackageName())) return;
      Notification n = s.getNotification();
      if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
      Bundle x = n.extras;
      CharSequence title = x.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE);
      if (title == null) title = x.getCharSequence(Notification.EXTRA_TITLE);
      Parcelable[] list = x.getParcelableArray(Notification.EXTRA_MESSAGES);
      if (list != null) {
        for (Parcelable p : list) {
          Bundle m = (Bundle) p;
          CharSequence who = m.getCharSequence("sender");
          add(app, String.valueOf(title), who == null ? "ខ្ញុំ" : who.toString(), m.getCharSequence("text"), m.getLong("time"));
        }
      } else if (Notification.CATEGORY_MESSAGE.equals(n.category)) {
        add(app, String.valueOf(title), String.valueOf(title), x.getCharSequence(Notification.EXTRA_TEXT), n.when);
      }
    } catch (Exception ignore) {}
  }

  private void add(int app, String chat, String from, CharSequence body, long time) throws Exception {
    if (body == null) return;
    String text = body.toString();
    if (text.matches("(?is).*(otp|code|password|verification|កូដ|ពាក្យសម្ងាត់).*") && text.matches("(?s).*\\d[\\d -]{2,}\\d.*")) return;
    String id = time + "|" + from + "|" + text;
    if (!seen.add(app + "|" + chat + "|" + id)) return;
    if (seen.size() > 500) { Iterator<String> i = seen.iterator(); i.next(); i.remove(); }
    JSONObject o = new JSONObject().put("app", NAMES[app]).put("conversation_id", chat).put("conversation_name", chat)
        .put("message_id", id).put("from", from).put("text", text).put("type", "text").put("media_files", new JSONArray())
        .put("timestamp", new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(new Date(time)))
        .put("cap", UUID.randomUUID().toString());
    append(this, o.toString());
  }

  private static Set<String> chosen(Context c) {
    return c.getSharedPreferences("vth", MODE_PRIVATE).getStringSet("notifApps", new HashSet<>());
  }

  private static SecretKey key() throws Exception {
    KeyStore ks = KeyStore.getInstance("AndroidKeyStore");
    ks.load(null);
    if (!ks.containsAlias("vthNotif")) {
      KeyGenerator g = KeyGenerator.getInstance("AES", "AndroidKeyStore");
      g.init(new KeyGenParameterSpec.Builder("vthNotif", KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
          .setBlockModes("GCM").setEncryptionPaddings("NoPadding").build());
      g.generateKey();
    }
    return (SecretKey) ks.getKey("vthNotif", null);
  }

  private static File log(Context c) { return new File(c.getFilesDir(), "notif.log"); }

  private static synchronized void append(Context c, String json) throws Exception {
    Cipher e = Cipher.getInstance("AES/GCM/NoPadding");
    e.init(Cipher.ENCRYPT_MODE, key());
    String line = Base64.encodeToString(e.getIV(), Base64.NO_WRAP) + ":"
        + Base64.encodeToString(e.doFinal(json.getBytes(StandardCharsets.UTF_8)), Base64.NO_WRAP) + "\n";
    try (FileOutputStream out = new FileOutputStream(log(c), true)) { out.write(line.getBytes(StandardCharsets.UTF_8)); }
  }

  private static JSONObject open(String line) {
    try {
      String[] p = line.split(":");
      Cipher d = Cipher.getInstance("AES/GCM/NoPadding");
      d.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, Base64.decode(p[0], Base64.NO_WRAP)));
      return new JSONObject(new String(d.doFinal(Base64.decode(p[1], Base64.NO_WRAP)), StandardCharsets.UTF_8));
    } catch (Exception e) { return null; }
  }

  private static List<String> lines(Context c) {
    List<String> all = new ArrayList<>();
    try (BufferedReader r = new BufferedReader(new FileReader(log(c)))) {
      for (String l; (l = r.readLine()) != null; ) all.add(l);
    } catch (IOException ignore) {}
    return all;
  }

  static synchronized String read(Context c) {
    JSONArray out = new JSONArray();
    for (String l : lines(c)) { JSONObject o = open(l); if (o != null) out.put(o); }
    return out.toString();
  }

  /** removes everything up to the last backed-up message; does nothing if it is not there */
  static synchronized void done(Context c, String cap) {
    List<String> all = lines(c);
    for (int i = 0; i < all.size(); i++) {
      JSONObject o = open(all.get(i));
      if (o == null || !cap.equals(o.optString("cap"))) continue;
      try (PrintWriter w = new PrintWriter(log(c))) {
        for (String l : all.subList(i + 1, all.size())) w.println(l);
      } catch (IOException ignore) {}
      return;
    }
  }

  static void setup(Activity a) {
    Set<String> set = new HashSet<>(chosen(a));
    boolean[] on = new boolean[PKGS.length];
    for (int i = 0; i < PKGS.length; i++) on[i] = set.contains(PKGS[i]);
    new AlertDialog.Builder(a).setTitle("កត់ត្រាសារពីកម្មវិធី")
        .setMultiChoiceItems(NAMES, on, (d, i, v) -> { if (v) set.add(PKGS[i]); else set.remove(PKGS[i]); })
        .setNegativeButton("បោះបង់", null)
        .setPositiveButton("រក្សាទុក", (d, w) -> {
          a.getSharedPreferences("vth", MODE_PRIVATE).edit().putStringSet("notifApps", set).apply();
          a.startActivity(new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
        }).show();
  }
}
