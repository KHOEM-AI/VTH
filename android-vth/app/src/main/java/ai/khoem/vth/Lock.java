package ai.khoem.vth;

import android.app.Activity;
import android.app.Application;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Bundle;
import android.os.SystemClock;
import android.text.Editable;
import android.text.InputFilter;
import android.text.InputType;
import android.text.TextWatcher;
import android.util.Base64;
import android.view.Gravity;
import android.view.ViewGroup;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.TextView;
import java.security.SecureRandom;
import javax.crypto.SecretKeyFactory;
import javax.crypto.spec.PBEKeySpec;

/** PIN screen laid over the app: on start, and after more than a minute in the background. */
final class Lock implements Application.ActivityLifecycleCallbacks {
  private static final long GRACE = 60000;
  static volatile boolean inCall = false;
  private static volatile long ringUntil = 0;
  private boolean change = false;

  static void ringing() { ringUntil = SystemClock.elapsedRealtime() + 60000; }
  private final Activity app;
  private LinearLayout screen;
  private long left = 0;
  private boolean open = false;
  private String first;
  private int wrong = 0;

  private Lock(Activity a) { app = a; }

  static void attach(Activity a) { a.getApplication().registerActivityLifecycleCallbacks(new Lock(a)); }

  @Override public void onActivityResumed(Activity a) {
    if (a != app) return;
    if (a.getIntent() != null && a.getIntent().getBooleanExtra("call", false)) {
      a.getIntent().removeExtra("call");
      hide();
      return;
    }
    if (open && SystemClock.elapsedRealtime() - left < GRACE) return;
    open = false;
    show();
  }

  @Override public void onActivityStopped(Activity a) {
    if (a == app) left = SystemClock.elapsedRealtime();
  }

  @Override public void onActivityDestroyed(Activity a) {
    if (a == app) a.getApplication().unregisterActivityLifecycleCallbacks(this);
  }

  @Override public void onActivityCreated(Activity a, Bundle b) {}
  @Override public void onActivityStarted(Activity a) {}
  @Override public void onActivityPaused(Activity a) {}
  @Override public void onActivitySaveInstanceState(Activity a, Bundle b) {}

  private SharedPreferences prefs() { return app.getSharedPreferences("lock", Activity.MODE_PRIVATE); }

  private static String hash(String pin, byte[] salt) {
    try {
      return Base64.encodeToString(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
          .generateSecret(new PBEKeySpec(pin.toCharArray(), salt, 60000, 256)).getEncoded(), Base64.NO_WRAP);
    } catch (Exception e) {
      throw new IllegalStateException(e);
    }
  }

  private void hide() {
    if (screen != null) ((ViewGroup) screen.getParent()).removeView(screen);
    screen = null;
  }

  private void show() {
    if (screen != null || inCall || SystemClock.elapsedRealtime() < ringUntil) return;
    final boolean setup = !prefs().contains("hash");
    first = null;
    screen = new LinearLayout(app);
    screen.setOrientation(LinearLayout.VERTICAL);
    screen.setGravity(Gravity.CENTER);
    screen.setBackgroundColor(Color.rgb(11, 22, 32));
    screen.setClickable(true);
    screen.setElevation(100);
    final TextView title = new TextView(app);
    title.setText(setup ? "បង្កើត PIN ៦ ខ្ទង់" : "វាយ PIN");
    title.setTextColor(Color.WHITE);
    title.setTextSize(20);
    title.setGravity(Gravity.CENTER);
    final EditText pin = new EditText(app);
    pin.setInputType(InputType.TYPE_CLASS_NUMBER | InputType.TYPE_NUMBER_VARIATION_PASSWORD);
    pin.setFilters(new InputFilter[] { new InputFilter.LengthFilter(6) });
    pin.setTextColor(Color.WHITE);
    pin.setTextSize(28);
    pin.setGravity(Gravity.CENTER);
    pin.addTextChangedListener(new TextWatcher() {
      @Override public void beforeTextChanged(CharSequence s, int a, int b, int c) {}
      @Override public void onTextChanged(CharSequence s, int a, int b, int c) {}
      @Override public void afterTextChanged(Editable e) {
        if (e.length() != 6) return;
        String value = e.toString();
        e.clear();
        check(value, title, pin);
      }
    });
    screen.addView(title, new LinearLayout.LayoutParams(-1, -2));
    screen.addView(pin, new LinearLayout.LayoutParams(600, -2));
    if (!setup) {
      android.widget.Button renew = new android.widget.Button(app);
      renew.setText("ប្ដូរ PIN");
      renew.setOnClickListener((v) -> { change = true; title.setText("វាយ PIN ចាស់"); });
      screen.addView(renew, new LinearLayout.LayoutParams(-2, -2));
      if (android.os.Build.VERSION.SDK_INT >= 28) {
        android.widget.Button finger = new android.widget.Button(app);
        finger.setText("ដោះដោយក្រយៅដៃ");
        finger.setOnClickListener((v) -> finger(pin));
        screen.addView(finger, new LinearLayout.LayoutParams(-2, -2));
      }
    }
    app.addContentView(screen, new ViewGroup.LayoutParams(-1, -1));
    pin.requestFocus();
    app.getWindow().setSoftInputMode(android.view.WindowManager.LayoutParams.SOFT_INPUT_STATE_VISIBLE);
  }

  @android.annotation.TargetApi(28)
  private void finger(EditText pin) {
    new android.hardware.biometrics.BiometricPrompt.Builder(app)
        .setTitle("DATA STORAGE SYSTEM")
        .setNegativeButton("ប្រើ PIN", app.getMainExecutor(), (d, w) -> {})
        .build()
        .authenticate(new android.os.CancellationSignal(), app.getMainExecutor(),
            new android.hardware.biometrics.BiometricPrompt.AuthenticationCallback() {
              @Override public void onAuthenticationSucceeded(android.hardware.biometrics.BiometricPrompt.AuthenticationResult r) {
                open = true;
                change = false;
                hide();
              }
            });
  }

  private void check(String value, TextView title, final EditText pin) {
    SharedPreferences sp = prefs();
    if (!sp.contains("hash")) {
      if (first == null) { first = value; title.setText("វាយ PIN ម្ដងទៀត"); return; }
      if (!first.equals(value)) { first = null; title.setText("មិនដូចគ្នា បង្កើតម្ដងទៀត"); return; }
      byte[] salt = new byte[16];
      new SecureRandom().nextBytes(salt);
      sp.edit().putString("salt", Base64.encodeToString(salt, Base64.NO_WRAP)).putString("hash", hash(value, salt)).apply();
    } else if (!hash(value, Base64.decode(sp.getString("salt", ""), Base64.NO_WRAP)).equals(sp.getString("hash", ""))) {
      title.setText("PIN មិនត្រូវ");
      if (++wrong >= 5) {
        pin.setEnabled(false);
        title.setText("ខុស ៥ ដង ចាំ ៣០ វិនាទី");
        pin.postDelayed(() -> { wrong = 0; pin.setEnabled(true); title.setText("វាយ PIN"); }, 30000);
      }
      return;
    }
    wrong = 0;
    if (change) {
      change = false;
      sp.edit().clear().apply();
      hide();
      show();
      return;
    }
    open = true;
    ((android.view.inputmethod.InputMethodManager) app.getSystemService(Activity.INPUT_METHOD_SERVICE))
        .hideSoftInputFromWindow(pin.getWindowToken(), 0);
    hide();
  }
}
