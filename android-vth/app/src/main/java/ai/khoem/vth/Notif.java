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
  private static final String[] NAMES = { "Telegram", "WhatsApp", "Messenger", "Instagram", "LINE", "Viber", "Zalo", "WeChat", "Signal", "Messages", "Messenger Lite", "Facebook", "WhatsApp Business", "Telegram X", "TikTok", "TikTok Asia", "Discord", "Snapchat", "X", "KakaoTalk", "imo", "Teams", "Slack", "Samsung Messages", "Google Chat", "Google Meet", "QQ", "QQ International", "Threema", "Element", "Element X", "Session", "SimpleX Chat", "Briar", "Reddit", "LinkedIn", "Telegram (web)" };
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
      "com.samsung.android.messaging",
      "com.google.android.apps.dynamite",
      "com.google.android.apps.tachyon",
      "com.tencent.mobileqq",
      "com.tencent.mobileqqi",
      "ch.threema.app",
      "im.vector.app",
      "io.element.android.x",
      "network.loki.messenger",
      "chat.simplex.app",
      "org.briarproject.briar.android",
      "com.reddit.frontpage",
      "com.linkedin.android",
      "org.telegram.messenger.web" };
  private final Set<String> seen = new LinkedHashSet<>();

  @Override public void onNotificationPosted(StatusBarNotification s) {
    try {
      String pkg = s.getPackageName();
      if (pkg.equals(getPackageName())) return;
      Notification n = s.getNotification();
      // any app that posts chat-style notifications is offered in the list, unticked
      if (!Arrays.asList(PKGS).contains(pkg)
          && (Notification.CATEGORY_MESSAGE.equals(n.category) || n.extras.containsKey(Notification.EXTRA_MESSAGES))) remember(this, pkg);
      if (!chosen(this).contains(pkg)) return;
      String app = name(this, pkg);
      if ((n.flags & Notification.FLAG_GROUP_SUMMARY) != 0) return;
      Bundle x = n.extras;
      CharSequence title = x.getCharSequence(Notification.EXTRA_CONVERSATION_TITLE);
      if (title == null) title = x.getCharSequence(Notification.EXTRA_TITLE);
      Parcelable[] list = x.getParcelableArray(Notification.EXTRA_MESSAGES);
      if (list != null) {
        for (Parcelable p : list) {
          Bundle m = (Bundle) p;
          CharSequence who = m.getCharSequence("sender");
          String mime = m.getString("type");
          String type = mime == null ? "text" : mime.startsWith("audio/") ? "audio" : mime.startsWith("video/") ? "video" : mime.startsWith("image/") ? "image" : "file";
          CharSequence body = m.getCharSequence("text");
          if ((body == null || body.length() == 0) && mime != null) body = "[" + type + "]";
          add(app, String.valueOf(title), who == null ? "ខ្ញុំ" : who.toString(), body, m.getLong("time"), type);
        }
      } else if (Notification.CATEGORY_MESSAGE.equals(n.category)) {
        add(app, String.valueOf(title), String.valueOf(title), x.getCharSequence(Notification.EXTRA_TEXT), n.when, "text");
      }
    } catch (Exception ignore) {}
  }

  private void add(String app, String chat, String from, CharSequence body, long time, String type) throws Exception {
    if (body == null) return;
    String text = body.toString();
    if (text.matches("(?is).*(otp|code|password|verification|កូដ|ពាក្យសម្ងាត់).*") && text.matches("(?s).*\\d[\\d -]{2,}\\d.*")) return;
    String id = time + "|" + from + "|" + text;
    if (!seen.add(app + "|" + chat + "|" + id)) return;
    if (seen.size() > 500) { Iterator<String> i = seen.iterator(); i.next(); i.remove(); }
    JSONObject o = new JSONObject().put("app", app).put("conversation_id", chat).put("conversation_name", chat)
        .put("message_id", id).put("from", from).put("text", text).put("type", type).put("media_files", new JSONArray())
        .put("timestamp", new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss", Locale.US).format(new Date(time)))
        .put("cap", UUID.randomUUID().toString());
    append(this, o.toString());
  }

  private static Set<String> chosen(Context c) {
    return c.getSharedPreferences("vth", MODE_PRIVATE).getStringSet("notifApps", new HashSet<>());
  }

  private static String name(Context c, String pkg) {
    int i = Arrays.asList(PKGS).indexOf(pkg);
    if (i >= 0) return NAMES[i];
    try {
      android.content.pm.PackageManager pm = c.getPackageManager();
      return pm.getApplicationLabel(pm.getApplicationInfo(pkg, 0)).toString();
    } catch (Exception e) { return pkg; }
  }

  private static Set<String> found(Context c) {
    return c.getSharedPreferences("vth", MODE_PRIVATE).getStringSet("notifFound", new HashSet<>());
  }

  private static void remember(Context c, String pkg) {
    if (found(c).contains(pkg)) return;
    Set<String> set = new HashSet<>(found(c));
    set.add(pkg);
    c.getSharedPreferences("vth", MODE_PRIVATE).edit().putStringSet("notifFound", set).apply();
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

  private static boolean installed(Context c, String pkg) {
    try { c.getPackageManager().getApplicationInfo(pkg, 0); return true; }
    catch (Exception e) { return false; }
  }

  // the app's own icon from this phone; a plain letter for an app that is not installed
  private static android.graphics.drawable.Drawable icon(Context c, String pkg, String name) {
    try { return c.getPackageManager().getApplicationIcon(pkg); } catch (Exception ignored) {}
    android.graphics.Bitmap b = android.graphics.Bitmap.createBitmap(96, 96, android.graphics.Bitmap.Config.ARGB_8888);
    android.graphics.Canvas canvas = new android.graphics.Canvas(b);
    android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
    // a steady colour for each name, so the letters are easy to tell apart
    paint.setColor(android.graphics.Color.HSVToColor(new float[] { Math.floorMod(name.hashCode(), 360), 0.55f, 0.65f }));
    canvas.drawCircle(48, 48, 48, paint);
    paint.setColor(0xffffffff);
    paint.setTextSize(48);
    paint.setTextAlign(android.graphics.Paint.Align.CENTER);
    canvas.drawText(name.substring(0, name.offsetByCodePoints(0, 1)), 48, 65, paint);
    return new android.graphics.drawable.BitmapDrawable(c.getResources(), b);
  }

  // this phone's own dialer and SMS app, plus the extra ones the owner uses
  private static List<String> phoneApps(Context c) {
    List<String> out = new ArrayList<>();
    try {
      Intent main = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
      for (android.content.pm.ResolveInfo r : c.getPackageManager().queryIntentActivities(main, 0)) {
        String label = String.valueOf(r.loadLabel(c.getPackageManager()));
        if (label.equalsIgnoreCase("#Messages") || label.equalsIgnoreCase("Contacts Home")) out.add(r.activityInfo.packageName);
      }
      android.telecom.TelecomManager t = (android.telecom.TelecomManager) c.getSystemService(Context.TELECOM_SERVICE);
      if (t != null && t.getDefaultDialerPackage() != null) out.add(t.getDefaultDialerPackage());
      String sms = android.provider.Telephony.Sms.getDefaultSmsPackage(c);
      if (sms != null) out.add(sms);
    } catch (Exception ignored) {}
    return out;
  }

  static void setup(Activity a) {
    Set<String> set = new HashSet<>(chosen(a));
    List<String> pkgs = new ArrayList<>(Arrays.asList(PKGS));
    for (String p : found(a)) if (!pkgs.contains(p)) pkgs.add(p);
    // every other app on this phone (video, dating, chat...): shown unticked, the owner ticks what he wants
    final Set<String> extras = new HashSet<>();
    try {
      List<String> more = new ArrayList<>();
      Intent launcher = new Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER);
      for (android.content.pm.ResolveInfo r : a.getPackageManager().queryIntentActivities(launcher, 0)) {
        String p = r.activityInfo.packageName;
        if (!p.equals(a.getPackageName()) && !pkgs.contains(p) && !more.contains(p)) more.add(p);
      }
      more.sort((x, y) -> name(a, x).compareToIgnoreCase(name(a, y)));
      pkgs.addAll(more);
      extras.addAll(more);
    } catch (Exception ignored) {}
    for (String p : phoneApps(a)) { pkgs.remove(p); pkgs.add(0, p); }
    // apps on this phone come first
    pkgs.sort((x, y) -> Boolean.compare(installed(a, y), installed(a, x)));
    String[] names = new String[pkgs.size()];
    android.graphics.drawable.Drawable[] icons = new android.graphics.drawable.Drawable[pkgs.size()];
    int size = Math.round(36 * a.getResources().getDisplayMetrics().density);
    for (int i = 0; i < names.length; i++) {
      names[i] = name(a, pkgs.get(i));
      icons[i] = icon(a, pkgs.get(i), names[i]);
      icons[i].setBounds(0, 0, size, size);
    }
    CharSequence[] labels = new CharSequence[names.length];
    for (int i = 0; i < names.length; i++) {
      labels[i] = names[i];
      if (installed(a, pkgs.get(i))) continue;
      android.text.SpannableString two = new android.text.SpannableString(names[i] + "\nមិនទាន់ដំឡើង");
      two.setSpan(new android.text.style.RelativeSizeSpan(0.7f), names[i].length(), two.length(), 0);
      two.setSpan(new android.text.style.ForegroundColorSpan(0xff9ca3af), names[i].length(), two.length(), 0);
      labels[i] = two;
    }
    AlertDialog.Builder builder = new AlertDialog.Builder(a).setTitle("កត់ត្រាសារពីកម្មវិធី");
    android.widget.ListView list = new android.widget.ListView(builder.getContext());
    list.setChoiceMode(android.widget.AbsListView.CHOICE_MODE_MULTIPLE);
    list.setAdapter(new android.widget.ArrayAdapter<CharSequence>(builder.getContext(), android.R.layout.simple_list_item_multiple_choice, labels) {
      @Override public android.view.View getView(int i, android.view.View reuse, android.view.ViewGroup parent) {
        android.widget.TextView row = (android.widget.TextView) super.getView(i, reuse, parent);
        row.setCompoundDrawablesRelative(icons[i], null, null, null);
        row.setCompoundDrawablePadding(size / 2);
        return row;
      }
    });
    for (int i = 0; i < names.length; i++) list.setItemChecked(i, set.contains(pkgs.get(i)));
    list.setOnItemClickListener((parent, view, i, id) -> {
      if (list.isItemChecked(i)) set.add(pkgs.get(i)); else set.remove(pkgs.get(i));
    });
    AlertDialog dialog = builder.setView(list)
        .setNeutralButton("ជ្រើសទាំងអស់", null)
        .setNegativeButton("បោះបង់", null)
        .setPositiveButton("រក្សាទុក", (d, w) -> {
          a.getSharedPreferences("vth", MODE_PRIVATE).edit().putStringSet("notifApps", set).apply();
          a.startActivity(new Intent(android.provider.Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS));
        }).show();
    // set after show(), so that ticking everything does not close the list
    dialog.getButton(AlertDialog.BUTTON_NEUTRAL).setOnClickListener((v) -> {
      for (int i = 0; i < names.length; i++) {
        if (extras.contains(pkgs.get(i))) continue; // select-all: chat apps only
        set.add(pkgs.get(i));
        list.setItemChecked(i, true);
      }
    });
  }
}
