package com.hifin.verification;

import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.view.inputmethod.EditorInfo;
import android.widget.Button;
import android.widget.EditText;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * HiFin Verification entry screen.
 * Build this helper as an Android module, then merge its classes.dex into the target APK.
 */
public class VerificationActivity extends Activity {
    // Register APP001 in the HiFin Admin Panel before building/merging this helper.
    private static final String API_BASE = "https://hifin-verification-api.ssuu9640.workers.dev";
    private static final String APP_ID = "APP001";

    // Keep the original first screen as the next step after HiFin verification.
    private static final String ORIGINAL_ENTRY_ACTIVITY = "com.lunarwire.LoginActivity";
    private static final String PREFS = "hifin_verification";
    private static final String SESSION_TOKEN = "session_token";
    private static final String INSTALLATION_ID = "installation_id";

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private LinearLayout root;
    private LinearLayout buttonContainer;
    private EditText keyInput;
    private TextView statusView;
    private Button verifyButton;
    private ProgressBar progressBar;
    private String installationId;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        installationId = getInstallationId();
        buildScreen();
        setStatus("Menghubungkan ke server verifikasi...", false);
        setBusy(true);

        executor.execute(() -> {
            try {
                String saved = getPreferencesStore().getString(SESSION_TOKEN, "");
                if (!saved.isEmpty() && checkSession(saved)) {
                    runOnUiThread(this::openOriginalEntry);
                    return;
                }
                getPreferencesStore().edit().remove(SESSION_TOKEN).apply();
                JSONObject config = getConfig();
                runOnUiThread(() -> {
                    renderDynamicButtons(config.optJSONArray("buttons"));
                    setStatus("Masukkan verification key untuk melanjutkan.", false);
                    setBusy(false);
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    setStatus("Tidak dapat menghubungi server. Periksa koneksi internet lalu coba lagi.\n" + safeMessage(error), true);
                    setBusy(false);
                });
            }
        });
    }

    private void buildScreen() {
        ScrollView scroll = new ScrollView(this);
        scroll.setFillViewport(true);
        root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(dp(24), dp(28), dp(24), dp(28));
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackgroundColor(Color.rgb(11, 18, 32));
        scroll.addView(root, new ScrollView.LayoutParams(-1, -1));
        setContentView(scroll);

        TextView logo = new TextView(this);
        logo.setText("HF");
        logo.setTextSize(22);
        logo.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        logo.setTextColor(Color.rgb(7, 30, 25));
        logo.setGravity(Gravity.CENTER);
        GradientDrawable logoBg = new GradientDrawable(GradientDrawable.Orientation.TL_BR,
                new int[]{Color.rgb(103, 223, 181), Color.rgb(40, 125, 130)});
        logoBg.setCornerRadius(dp(18));
        logo.setBackground(logoBg);
        LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(dp(64), dp(64));
        logoParams.bottomMargin = dp(16);
        root.addView(logo, logoParams);

        TextView title = new TextView(this);
        title.setText("HiFin Verification");
        title.setTextColor(Color.WHITE);
        title.setTextSize(25);
        title.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        title.setGravity(Gravity.CENTER);
        root.addView(title, matchWrap());

        TextView subtitle = new TextView(this);
        subtitle.setText("SECURE LICENSE AUTHENTICATION");
        subtitle.setTextColor(Color.rgb(142, 165, 187));
        subtitle.setTextSize(11);
        subtitle.setGravity(Gravity.CENTER);
        subtitle.setLetterSpacing(0.12f);
        LinearLayout.LayoutParams subParams = matchWrap();
        subParams.topMargin = dp(5);
        subParams.bottomMargin = dp(30);
        root.addView(subtitle, subParams);

        TextView section = new TextView(this);
        section.setText("VERIFIKASI LISENSI");
        section.setTextColor(Color.WHITE);
        section.setTextSize(15);
        section.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        section.setGravity(Gravity.CENTER_VERTICAL);
        root.addView(section, matchWrap());

        TextView description = new TextView(this);
        description.setText("Masukkan key verifikasi untuk melanjutkan ke aplikasi.");
        description.setTextColor(Color.rgb(160, 176, 198));
        description.setTextSize(13);
        LinearLayout.LayoutParams descParams = matchWrap();
        descParams.topMargin = dp(5);
        descParams.bottomMargin = dp(16);
        root.addView(description, descParams);

        keyInput = new EditText(this);
        keyInput.setSingleLine(true);
        keyInput.setTextSize(15);
        keyInput.setTextColor(Color.WHITE);
        keyInput.setHintTextColor(Color.rgb(110, 130, 154));
        keyInput.setHint("Masukkan verification key...");
        keyInput.setPadding(dp(15), dp(13), dp(15), dp(13));
        keyInput.setImeOptions(EditorInfo.IME_ACTION_DONE);
        GradientDrawable inputBg = new GradientDrawable();
        inputBg.setColor(Color.rgb(18, 30, 48));
        inputBg.setCornerRadius(dp(12));
        inputBg.setStroke(dp(1), Color.rgb(43, 61, 84));
        keyInput.setBackground(inputBg);
        root.addView(keyInput, matchWrap());

        verifyButton = new Button(this);
        verifyButton.setText("VERIFIKASI KEY");
        verifyButton.setTextColor(Color.rgb(6, 25, 20));
        verifyButton.setAllCaps(false);
        verifyButton.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        verifyButton.setBackground(buttonBackground(Color.rgb(86, 204, 166)));
        LinearLayout.LayoutParams verifyParams = matchWrap();
        verifyParams.topMargin = dp(12);
        root.addView(verifyButton, verifyParams);
        verifyButton.setOnClickListener(v -> submitKey());

        progressBar = new ProgressBar(this);
        progressBar.setVisibility(View.GONE);
        LinearLayout.LayoutParams progressParams = new LinearLayout.LayoutParams(dp(34), dp(34));
        progressParams.gravity = Gravity.CENTER_HORIZONTAL;
        progressParams.topMargin = dp(14);
        root.addView(progressBar, progressParams);

        statusView = new TextView(this);
        statusView.setTextColor(Color.rgb(164, 184, 207));
        statusView.setTextSize(12);
        statusView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams statusParams = matchWrap();
        statusParams.topMargin = dp(10);
        statusParams.bottomMargin = dp(22);
        root.addView(statusView, statusParams);

        TextView buttonsTitle = new TextView(this);
        buttonsTitle.setText("TAUTAN TAMBAHAN");
        buttonsTitle.setTextColor(Color.WHITE);
        buttonsTitle.setTextSize(13);
        buttonsTitle.setTypeface(Typeface.DEFAULT, Typeface.BOLD);
        LinearLayout.LayoutParams btTitleParams = matchWrap();
        btTitleParams.topMargin = dp(8);
        btTitleParams.bottomMargin = dp(10);
        root.addView(buttonsTitle, btTitleParams);

        buttonContainer = new LinearLayout(this);
        buttonContainer.setOrientation(LinearLayout.VERTICAL);
        root.addView(buttonContainer, matchWrap());

        TextView footer = new TextView(this);
        footer.setText("HiFin Verification System");
        footer.setTextColor(Color.rgb(105, 125, 148));
        footer.setTextSize(11);
        footer.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams footerParams = matchWrap();
        footerParams.topMargin = dp(28);
        root.addView(footer, footerParams);
    }

    private void submitKey() {
        final String key = keyInput.getText().toString().trim();
        if (key.isEmpty()) {
            setStatus("Masukkan key verifikasi terlebih dahulu.", true);
            return;
        }
        setBusy(true);
        setStatus("Sedang memeriksa verification key...", false);
        executor.execute(() -> {
            try {
                JSONObject body = new JSONObject();
                body.put("appId", APP_ID);
                body.put("packageName", getPackageName());
                body.put("installationId", installationId);
                body.put("key", key);
                JSONObject result = postJson("/api/verify", body, null);
                if (!result.optBoolean("ok")) throw new Exception(messageFor(result.optString("error")));
                String token = result.optString("sessionToken", "");
                if (token.isEmpty()) throw new Exception("Server tidak mengembalikan sesi verifikasi.");
                getPreferencesStore().edit().putString(SESSION_TOKEN, token).apply();
                runOnUiThread(() -> {
                    setStatus("Verifikasi berhasil. Membuka aplikasi...", false);
                    openOriginalEntry();
                });
            } catch (Exception error) {
                runOnUiThread(() -> {
                    setStatus(safeMessage(error), true);
                    setBusy(false);
                });
            }
        });
    }

    private JSONObject getConfig() throws Exception {
        String path = "/api/config?appId=" + URLEncoder.encode(APP_ID, "UTF-8") +
                "&packageName=" + URLEncoder.encode(getPackageName(), "UTF-8");
        JSONObject result = requestJson("GET", path, null, null);
        if (!result.optBoolean("ok")) throw new Exception(messageFor(result.optString("error", "CONFIG_FAILED")));
        return result;
    }

    private boolean checkSession(String token) throws Exception {
        JSONObject body = new JSONObject();
        body.put("appId", APP_ID);
        body.put("packageName", getPackageName());
        body.put("installationId", installationId);
        JSONObject result = postJson("/api/session/check", body, token);
        return result.optBoolean("ok") && result.optBoolean("valid");
    }

    private JSONObject postJson(String path, JSONObject body, String bearerToken) throws Exception {
        return requestJson("POST", path, body, bearerToken);
    }

    private JSONObject requestJson(String method, String path, JSONObject body, String bearerToken) throws Exception {
        HttpURLConnection connection = null;
        try {
            URL url = new URL(API_BASE + path);
            connection = (HttpURLConnection) url.openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(12000);
            connection.setReadTimeout(15000);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept", "application/json");
            if (bearerToken != null && !bearerToken.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + bearerToken);
            if (body != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            }
            int code = connection.getResponseCode();
            InputStream stream = code >= 200 && code < 400 ? connection.getInputStream() : connection.getErrorStream();
            StringBuilder content = new StringBuilder();
            if (stream != null) {
                try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = reader.readLine()) != null) content.append(line);
                }
            }
            JSONObject result = content.length() == 0 ? new JSONObject() : new JSONObject(content.toString());
            if (code < 200 || code >= 300) {
                if (!result.has("error")) result.put("error", "HTTP_" + code);
                return result;
            }
            return result;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private void renderDynamicButtons(JSONArray buttons) {
        buttonContainer.removeAllViews();
        if (buttons == null || buttons.length() == 0) {
            TextView empty = new TextView(this);
            empty.setText("Tidak ada tautan tambahan.");
            empty.setTextColor(Color.rgb(112, 133, 156));
            empty.setTextSize(12);
            buttonContainer.addView(empty, matchWrap());
            return;
        }
        for (int i = 0; i < buttons.length(); i++) {
            JSONObject item = buttons.optJSONObject(i);
            if (item == null) continue;
            String text = item.optString("text", "LINK");
            String url = item.optString("url", "");
            if (!url.startsWith("https://")) continue;
            Button button = new Button(this);
            button.setText(text);
            button.setAllCaps(false);
            button.setTextColor(Color.WHITE);
            button.setBackground(buttonBackground(Color.rgb(31, 50, 73)));
            LinearLayout.LayoutParams params = matchWrap();
            params.topMargin = dp(7);
            buttonContainer.addView(button, params);
            button.setOnClickListener(v -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url))); }
                catch (Exception error) { Toast.makeText(this, "Tautan tidak dapat dibuka.", Toast.LENGTH_SHORT).show(); }
            });
        }
    }

    private void setBusy(boolean busy) {
        verifyButton.setEnabled(!busy);
        verifyButton.setAlpha(busy ? 0.55f : 1f);
        progressBar.setVisibility(busy ? View.VISIBLE : View.GONE);
    }

    private void setStatus(String message, boolean error) {
        statusView.setText(message);
        statusView.setTextColor(error ? Color.rgb(255, 132, 145) : Color.rgb(164, 184, 207));
    }

    private String messageFor(String code) {
        if ("KEY_NOT_FOUND".equals(code)) return "Key tidak ditemukan.";
        if ("KEY_EXPIRED".equals(code)) return "Masa berlaku key telah berakhir.";
        if ("KEY_DISABLED".equals(code)) return "Key telah dinonaktifkan administrator.";
        if ("KEY_REVOKED".equals(code)) return "Key telah dicabut.";
        if ("DEVICE_LIMIT_REACHED".equals(code)) return "Batas aktivasi perangkat telah tercapai.";
        if ("APPLICATION_DISABLED".equals(code) || "APPLICATION_NOT_AVAILABLE".equals(code)) return "Aplikasi tidak tersedia atau sedang dinonaktifkan administrator.";
        if ("PACKAGE_MISMATCH".equals(code)) return "Identitas aplikasi tidak cocok.";
        if ("KEY_WRONG_APPLICATION".equals(code)) return "Key ini bukan untuk aplikasi ini.";
        if ("SESSION_INVALID".equals(code)) return "Sesi tidak valid. Silakan verifikasi ulang.";
        if ("INTERNAL_ERROR".equals(code)) return "Server mengalami kesalahan. Coba kembali beberapa saat lagi.";
        return "Verifikasi ditolak: " + code;
    }

    private String safeMessage(Exception error) {
        String message = error.getMessage();
        if (message == null || message.trim().isEmpty()) return "Terjadi kesalahan saat verifikasi.";
        if (message.startsWith("HTTP_") || message.contains("CLEARTEXT")) return "Server tidak dapat dijangkau. Periksa konfigurasi API dan koneksi internet.";
        return message;
    }

    private String getInstallationId() {
        SharedPreferences prefs = getPreferencesStore();
        String id = prefs.getString(INSTALLATION_ID, "");
        if (id.isEmpty()) {
            id = UUID.randomUUID().toString();
            prefs.edit().putString(INSTALLATION_ID, id).apply();
        }
        return id;
    }

    private SharedPreferences getPreferencesStore() {
        return getSharedPreferences(PREFS, MODE_PRIVATE);
    }

    private void openOriginalEntry() {
        try {
            Intent intent = new Intent();
            intent.setClassName(getPackageName(), ORIGINAL_ENTRY_ACTIVITY);
            startActivity(intent);
            finish();
        } catch (Exception error) {
            setStatus("Verifikasi berhasil, tetapi halaman asli gagal dibuka: " + safeMessage(error), true);
            setBusy(false);
        }
    }

    private GradientDrawable buttonBackground(int color) {
        GradientDrawable drawable = new GradientDrawable();
        drawable.setColor(color);
        drawable.setCornerRadius(dp(12));
        return drawable;
    }

    private LinearLayout.LayoutParams matchWrap() {
        return new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    }

    private int dp(float value) {
        return (int) (value * getResources().getDisplayMetrics().density + 0.5f);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        executor.shutdown();
    }
}
