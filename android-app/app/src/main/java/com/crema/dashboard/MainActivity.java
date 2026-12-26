package com.crema.dashboard;

import android.app.Activity;
import android.app.AlertDialog;
import android.content.DialogInterface;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.Build;
import android.os.Bundle;
import android.text.InputType;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.LinearLayout;

/**
 * 크레마 그랑데 (Android 4.4 KitKat, API 19) 전용 탁상 현황판 앱
 * - 상단 상태바/주소창 완전 숨김 (전체화면)
 * - 앱 실행 중 화면 자동 꺼짐 방지 (FLAG_KEEP_SCREEN_ON)
 * - 화면 길게 누르기 또는 뒤로가기 버튼으로 서버 주소 변경 및 새로고침 가능
 */
public class MainActivity extends Activity {

    private static final String PREFS_NAME = "crema_dashboard_prefs";
    private static final String KEY_SERVER_URL = "server_url";
    private static final String DEFAULT_URL = "http://192.168.0.39:3000";

    private WebView webView;
    private String currentUrl;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        // 타이틀바 숨김 + 전체화면 + 화면 꺼짐 방지
        requestWindowFeature(Window.FEATURE_NO_TITLE);
        getWindow().setFlags(
                WindowManager.LayoutParams.FLAG_FULLSCREEN,
                WindowManager.LayoutParams.FLAG_FULLSCREEN
        );
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);

        applyImmersiveMode();

        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        currentUrl = prefs.getString(KEY_SERVER_URL, DEFAULT_URL);

        webView = new WebView(this);
        webView.setBackgroundColor(Color.WHITE);
        webView.setScrollBarStyle(View.SCROLLBARS_INSIDE_OVERLAY);
        webView.setVerticalScrollBarEnabled(false);
        webView.setHorizontalScrollBarEnabled(false);

        WebSettings settings = webView.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setCacheMode(WebSettings.LOAD_NO_CACHE);
        settings.setUseWideViewPort(true);
        settings.setLoadWithOverviewMode(true);
        settings.setSupportZoom(false);
        settings.setBuiltInZoomControls(false);

        webView.setWebViewClient(new WebViewClient() {
            @Override
            public boolean shouldOverrideUrlLoading(WebView view, String url) {
                view.loadUrl(url);
                return true;
            }

            @Override
            public void onReceivedError(WebView view, int errorCode, String description, String failingUrl) {
                showErrorPage(failingUrl, description);
            }
        });

        // 화면을 길게 누르면 서버 주소 설정 / 새로고침 창 열기
        webView.setOnLongClickListener(new View.OnLongClickListener() {
            @Override
            public boolean onLongClick(View v) {
                showSettingsDialog();
                return true;
            }
        });

        setContentView(webView);
        webView.loadUrl(currentUrl);
    }

    @Override
    protected void onResume() {
        super.onResume();
        applyImmersiveMode();
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) {
            applyImmersiveMode();
        }
    }

    @Override
    public void onBackPressed() {
        // 뒤로가기 버튼으로 설정/새로고침 메뉴 열기
        showSettingsDialog();
    }

    private void applyImmersiveMode() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
            View decorView = getWindow().getDecorView();
            decorView.setSystemUiVisibility(
                    View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                            | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                            | View.SYSTEM_UI_FLAG_FULLSCREEN
                            | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
            );
        }
    }

    private void showErrorPage(String failingUrl, String description) {
        String safeUrl = failingUrl != null ? failingUrl : currentUrl;
        String safeDesc = description != null ? description : "";
        String html = "<!DOCTYPE html><html lang=\"ko\"><head><meta charset=\"UTF-8\">"
                + "<meta name=\"viewport\" content=\"width=device-width,initial-scale=1.0\">"
                + "<style>"
                + "body{margin:0;padding:40px 24px;background:#fff;color:#000;font-family:sans-serif;text-align:center;}"
                + "h1{font-size:26px;margin-bottom:14px;}"
                + "p{font-size:16px;line-height:1.6;margin:8px 0;}"
                + ".url{font-weight:bold;border:2px solid #000;padding:8px 12px;display:inline-block;margin:12px 0;}"
                + ".tip{margin-top:24px;font-size:14px;}"
                + "</style></head><body>"
                + "<h1>서버에 연결할 수 없습니다</h1>"
                + "<div class=\"url\">" + safeUrl + "</div>"
                + "<p>1. 맥북에서 서버(npm start)가 켜져 있는지 확인해 주세요.</p>"
                + "<p>2. 크레마와 맥북이 같은 Wi-Fi인지 확인해 주세요.</p>"
                + "<p class=\"tip\">화면을 <strong>길게 누르거나 뒤로가기</strong>를 누르면<br>접속 주소를 바꾸거나 새로고침할 수 있습니다.</p>"
                + "<p class=\"tip\">(" + safeDesc + ")</p>"
                + "</body></html>";

        webView.loadDataWithBaseURL(null, html, "text/html", "UTF-8", null);
    }

    private void showSettingsDialog() {
        final EditText input = new EditText(this);
        input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
        input.setText(currentUrl);
        input.setSelection(currentUrl.length());

        LinearLayout container = new LinearLayout(this);
        container.setOrientation(LinearLayout.VERTICAL);
        int pad = (int) (18 * getResources().getDisplayMetrics().density);
        container.setPadding(pad, pad / 2, pad, 0);
        container.addView(input);

        AlertDialog.Builder builder = new AlertDialog.Builder(this);
        builder.setTitle("크레마 현황판 설정");
        builder.setMessage("접속할 서버 주소를 입력하거나 새로고침하세요.");
        builder.setView(container);

        builder.setPositiveButton("저장 및 접속", new DialogInterface.OnClickListener() {
            @Override
            public void onClick(DialogInterface dialog, int which) {
                String newUrl = input.getText().toString().trim();
                if (newUrl.length() > 0) {
                    if (!newUrl.startsWith("http://") && !newUrl.startsWith("https://")) {
                        newUrl = "http://" + newUrl;
                    }
                    currentUrl = newUrl;
                    SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
                    prefs.edit().putString(KEY_SERVER_URL, currentUrl).apply();
                    webView.loadUrl(currentUrl);
                }
                applyImmersiveMode();
            }
        });

        builder.setNeutralButton("새로고침", new DialogInterface.OnClickListener() {
            @Override
            public void onClick(DialogInterface dialog, int which) {
                webView.loadUrl(currentUrl);
                applyImmersiveMode();
            }
        });

        builder.setNegativeButton("앱 종료", new DialogInterface.OnClickListener() {
            @Override
            public void onClick(DialogInterface dialog, int which) {
                finish();
            }
        });

        AlertDialog dialog = builder.create();
        dialog.show();
    }
}
