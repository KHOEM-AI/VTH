package ai.khoem.vth;

import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

/** Firebase wakes this even when the app was put to sleep. */
public class Push extends FirebaseMessagingService {
  @Override public void onMessageReceived(RemoteMessage m) {
    CallService.channels(this);
    try { CallService.check(this); } catch (Exception ignore) {}
  }

  @Override public void onNewToken(String token) {
    getSharedPreferences("vth", MODE_PRIVATE).edit().remove("fcm").apply();
  }
}
