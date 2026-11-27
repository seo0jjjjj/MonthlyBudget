package com.monthlybudget.app.ui.theme

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Typography
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.sp

@Immutable
data class ClearBalancePalette(
    val primary: Color,
    val primaryContainer: Color,
    val primaryFixed: Color,
    val primaryFixedDim: Color,
    val secondary: Color,
    val surface: Color,
    val surfaceContainer: Color,
    val surfaceContainerLow: Color,
    val surfaceContainerHigh: Color,
    val surfaceContainerLowest: Color,
    val onSurface: Color,
    val onSurfaceVariant: Color,
    val outline: Color,
    val outlineVariant: Color,
    val kakaoYellow: Color,
    val kakaoInk: Color,
    val emerald50: Color,
    val emerald100: Color,
    val amber50: Color,
    val amber300: Color,
    val amber800: Color,
    val rose50: Color,
    val trackSlate: Color,
    val blue600: Color,
    val slate400: Color
)

private val LightPalette = ClearBalancePalette(
    primary = Color(0xFF059669),
    primaryContainer = Color(0xFF047857),
    primaryFixed = Color(0xFFA7F3D0),
    primaryFixedDim = Color(0xFF6EE7B7),
    secondary = Color(0xFFE11D48),
    surface = Color(0xFFFAF8FF),
    surfaceContainer = Color(0xFFEAEDFF),
    surfaceContainerLow = Color(0xFFF2F3FF),
    surfaceContainerHigh = Color(0xFFDAE2FD),
    surfaceContainerLowest = Color(0xFFFFFFFF),
    onSurface = Color(0xFF0F172A),
    onSurfaceVariant = Color(0xFF475569),
    outline = Color(0xFF64748B),
    outlineVariant = Color(0xFFCBD5E1),
    kakaoYellow = Color(0xFFFEE500),
    kakaoInk = Color(0xFF191919),
    emerald50 = Color(0xFFECFDF5),
    emerald100 = Color(0xFFD1FAE5),
    amber50 = Color(0xFFFFFBEB),
    amber300 = Color(0xFFFCD34D),
    amber800 = Color(0xFF92400E),
    rose50 = Color(0xFFFFF1F2),
    trackSlate = Color(0xFFE2E8F0),
    blue600 = Color(0xFF2563EB),
    slate400 = Color(0xFF94A3B8)
)

private val DarkPalette = ClearBalancePalette(
    primary = Color(0xFF10B981),
    primaryContainer = Color(0xFF059669),
    primaryFixed = Color(0xFF065F46),
    primaryFixedDim = Color(0xFF34D399),
    secondary = Color(0xFFFB7185),
    surface = Color(0xFF020617),
    surfaceContainer = Color(0xFF1E293B),
    surfaceContainerLow = Color(0xFF0F172A),
    surfaceContainerHigh = Color(0xFF334155),
    surfaceContainerLowest = Color(0xFF0F172A),
    onSurface = Color(0xFFF1F5F9),
    onSurfaceVariant = Color(0xFFCBD5E1),
    outline = Color(0xFF94A3B8),
    outlineVariant = Color(0xFF334155),
    kakaoYellow = Color(0xFFFEE500),
    kakaoInk = Color(0xFF191919),
    emerald50 = Color(0xFF064E3B),
    emerald100 = Color(0xFF065F46),
    amber50 = Color(0xFF451A03),
    amber300 = Color(0xFFB45309),
    amber800 = Color(0xFFFDE68A),
    rose50 = Color(0xFF4C0519),
    trackSlate = Color(0xFF1E293B),
    blue600 = Color(0xFF60A5FA),
    slate400 = Color(0xFF94A3B8)
)

object ClearBalanceColors {
    private var activePalette by mutableStateOf(LightPalette)

    fun setDarkTheme(enabled: Boolean) {
        activePalette = if (enabled) DarkPalette else LightPalette
    }

    val Primary: Color get() = activePalette.primary
    val PrimaryContainer: Color get() = activePalette.primaryContainer
    val PrimaryFixed: Color get() = activePalette.primaryFixed
    val PrimaryFixedDim: Color get() = activePalette.primaryFixedDim
    val Secondary: Color get() = activePalette.secondary

    val Surface: Color get() = activePalette.surface
    val SurfaceContainer: Color get() = activePalette.surfaceContainer
    val SurfaceContainerLow: Color get() = activePalette.surfaceContainerLow
    val SurfaceContainerHigh: Color get() = activePalette.surfaceContainerHigh
    val SurfaceContainerLowest: Color get() = activePalette.surfaceContainerLowest

    val OnSurface: Color get() = activePalette.onSurface
    val OnSurfaceVariant: Color get() = activePalette.onSurfaceVariant
    val Outline: Color get() = activePalette.outline
    val OutlineVariant: Color get() = activePalette.outlineVariant

    val KakaoYellow: Color get() = activePalette.kakaoYellow
    val KakaoInk: Color get() = activePalette.kakaoInk
    val Emerald50: Color get() = activePalette.emerald50
    val Emerald100: Color get() = activePalette.emerald100
    val Amber50: Color get() = activePalette.amber50
    val Amber300: Color get() = activePalette.amber300
    val Amber800: Color get() = activePalette.amber800
    val Rose50: Color get() = activePalette.rose50
    val TrackSlate: Color get() = activePalette.trackSlate
    val Blue600: Color get() = activePalette.blue600
    val Slate400: Color get() = activePalette.slate400
}

private val LightColorScheme = lightColorScheme(
    primary = LightPalette.primary,
    onPrimary = Color.White,
    primaryContainer = LightPalette.primaryContainer,
    secondary = LightPalette.secondary,
    onSecondary = Color.White,
    background = LightPalette.surface,
    onBackground = LightPalette.onSurface,
    surface = LightPalette.surfaceContainerLowest,
    onSurface = LightPalette.onSurface,
    surfaceVariant = LightPalette.surfaceContainerLow,
    onSurfaceVariant = LightPalette.onSurfaceVariant,
    outline = LightPalette.outlineVariant
)

private val DarkColorScheme = darkColorScheme(
    primary = DarkPalette.primary,
    onPrimary = Color.White,
    primaryContainer = DarkPalette.primaryContainer,
    secondary = DarkPalette.secondary,
    onSecondary = Color.White,
    background = DarkPalette.surface,
    onBackground = DarkPalette.onSurface,
    surface = DarkPalette.surfaceContainerLowest,
    onSurface = DarkPalette.onSurface,
    surfaceVariant = DarkPalette.surfaceContainerLow,
    onSurfaceVariant = DarkPalette.onSurfaceVariant,
    outline = DarkPalette.outlineVariant
)

val ClearBalanceTypography = Typography(
    displayLarge = TextStyle(
        fontSize = 32.sp,
        lineHeight = 40.sp,
        fontWeight = FontWeight.Bold,
        fontFeatureSettings = "tnum"
    ),
    headlineMedium = TextStyle(
        fontSize = 22.sp,
        lineHeight = 30.sp,
        fontWeight = FontWeight.Bold,
        fontFeatureSettings = "tnum"
    ),
    titleMedium = TextStyle(
        fontSize = 16.sp,
        lineHeight = 24.sp,
        fontWeight = FontWeight.Bold,
        fontFeatureSettings = "tnum"
    ),
    bodyMedium = TextStyle(
        fontSize = 14.sp,
        lineHeight = 20.sp,
        fontWeight = FontWeight.Normal,
        fontFeatureSettings = "tnum"
    ),
    labelMedium = TextStyle(
        fontSize = 12.sp,
        lineHeight = 16.sp,
        fontWeight = FontWeight.SemiBold,
        fontFeatureSettings = "tnum"
    )
)

@Composable
fun ClearBalanceTheme(
    darkTheme: Boolean = false,
    content: @Composable () -> Unit
) {
    ClearBalanceColors.setDarkTheme(darkTheme)
    SideEffect {
        ClearBalanceColors.setDarkTheme(darkTheme)
    }
    MaterialTheme(
        colorScheme = if (darkTheme) DarkColorScheme else LightColorScheme,
        typography = ClearBalanceTypography,
        content = content
    )
}
