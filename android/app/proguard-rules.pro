# Keep MonthlyBudget WebView JS bridge methods intact if minification is enabled
-keepclassmembers class com.monthlybudget.app.bridge.MonthlyBudgetAndroidBridge {
    @android.webkit.JavascriptInterface <methods>;
}
