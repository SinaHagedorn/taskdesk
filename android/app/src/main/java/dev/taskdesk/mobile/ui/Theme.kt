package dev.taskdesk.mobile.ui

import androidx.compose.foundation.isSystemInDarkTheme
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.darkColorScheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Immutable
import androidx.compose.runtime.staticCompositionLocalOf
import androidx.compose.material3.Typography
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.text.font.Font
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.em
import dev.taskdesk.mobile.R

/** The palette of ios/Taskdesk/Theme.swift (the Mac app's web/styles.css): warm neutrals, black primary, green only for live, red only for errors. */
@Immutable
data class Palette(
    val bg: Color, val surface: Color, val surfaceStrong: Color, val line: Color, val ink: Color, val onInk: Color,
    val inkMuted: Color, val inkFaint: Color, val bubble: Color, val live: Color, val danger: Color, val info: Color,
    /** Priority tasks only: the bolt, the time left and the banner's edge. */
    val amber: Color,
)

private val Light = Palette(
    bg = Color(0xFFFAFAFA), surface = Color(0xFFFFFFFF), surfaceStrong = Color(0xFFE4E4E7), line = Color(0xFFE4E4E7),
    ink = Color(0xFF09090B), onInk = Color(0xFFFAFAFA), inkMuted = Color(0xFF52525B), inkFaint = Color(0xFF71717A),
    bubble = Color(0xFFF4F4F5), live = Color(0xFF15803D), danger = Color(0xFFB42318), info = Color(0xFF4A5F7A),
    amber = Color(0xFFB45309),
)
private val Dark = Palette(
    bg = Color(0xFF0C0C0E), surface = Color(0xFF09090B), surfaceStrong = Color(0xFF27272A), line = Color(0xFF27272A),
    ink = Color(0xFFFAFAFA), onInk = Color(0xFF18181B), inkMuted = Color(0xFFA1A1AA), inkFaint = Color(0xFF8B8B94),
    bubble = Color(0xFF27272A), live = Color(0xFF4ADE80), danger = Color(0xFFF07A6E), info = Color(0xFF9FB2CC),
    amber = Color(0xFFFBBF24),
)

val LocalPalette = staticCompositionLocalOf { Light }

@Composable
fun TaskdeskTheme(content: @Composable () -> Unit) {
    val p = if (isSystemInDarkTheme()) Dark else Light
    val scheme = if (isSystemInDarkTheme()) {
        darkColorScheme(primary = p.ink, onPrimary = p.onInk, background = p.bg, onBackground = p.ink, surface = p.bg, onSurface = p.ink,
            surfaceVariant = p.surfaceStrong, onSurfaceVariant = p.inkMuted, secondaryContainer = p.surfaceStrong, onSecondaryContainer = p.ink,
            outline = p.line, outlineVariant = p.line, error = p.danger,
            primaryContainer = p.ink, onPrimaryContainer = p.onInk, surfaceContainer = p.surface, surfaceContainerLow = p.surface,
            surfaceContainerHigh = p.surface, surfaceContainerHighest = p.surfaceStrong, surfaceContainerLowest = p.surface, surfaceTint = p.ink,
            secondary = p.ink, onSecondary = p.onInk, tertiary = p.live, onTertiary = p.onInk, tertiaryContainer = p.surfaceStrong,
            onTertiaryContainer = p.ink, inverseSurface = p.ink, inverseOnSurface = p.onInk, inversePrimary = p.surfaceStrong, scrim = Color.Black)
    } else {
        lightColorScheme(primary = p.ink, onPrimary = p.onInk, background = p.bg, onBackground = p.ink, surface = p.bg, onSurface = p.ink,
            surfaceVariant = p.surfaceStrong, onSurfaceVariant = p.inkMuted, secondaryContainer = p.surfaceStrong, onSecondaryContainer = p.ink,
            outline = p.line, outlineVariant = p.line, error = p.danger,
            primaryContainer = p.ink, onPrimaryContainer = p.onInk, surfaceContainer = p.surface, surfaceContainerLow = p.surface,
            surfaceContainerHigh = p.surface, surfaceContainerHighest = p.surfaceStrong, surfaceContainerLowest = p.surface, surfaceTint = p.ink,
            secondary = p.ink, onSecondary = p.onInk, tertiary = p.live, onTertiary = p.onInk, tertiaryContainer = p.surfaceStrong,
            onTertiaryContainer = p.ink, inverseSurface = p.ink, inverseOnSurface = p.onInk, inversePrimary = p.surfaceStrong, scrim = Color.Black)
    }
    androidx.compose.runtime.CompositionLocalProvider(LocalPalette provides p) {
        MaterialTheme(colorScheme = scheme, typography = TaskdeskType, content = content)
    }
}

/** Geist (Vercel, SIL OFL 1.1; the license ships in assets/licenses), the typeface of the website and the desktop app. */
val Geist = FontFamily(
    Font(R.font.geist_regular, FontWeight.Normal),
    Font(R.font.geist_medium, FontWeight.Medium),
    Font(R.font.geist_semibold, FontWeight.SemiBold),
    Font(R.font.geist_bold, FontWeight.Bold),
)
val GeistMono = FontFamily(Font(R.font.geist_mono_regular, FontWeight.Normal))

/** Material's type scale in Geist: tighter tracking than Roboto's defaults (body 0, titles a touch negative), so text
 *  reads compact and calm like the desktop app. */
private val TaskdeskType = Typography().let { t ->
    fun TextStyle.g(track: Double = 0.0, weight: FontWeight? = null) = copy(fontFamily = Geist, letterSpacing = track.em, fontWeight = weight ?: fontWeight)
    Typography(
        displayLarge = t.displayLarge.g(-0.02), displayMedium = t.displayMedium.g(-0.02), displaySmall = t.displaySmall.g(-0.02),
        headlineLarge = t.headlineLarge.g(-0.02, FontWeight.SemiBold), headlineMedium = t.headlineMedium.g(-0.02, FontWeight.SemiBold),
        headlineSmall = t.headlineSmall.g(-0.015, FontWeight.SemiBold),
        titleLarge = t.titleLarge.g(-0.01, FontWeight.SemiBold), titleMedium = t.titleMedium.g(-0.005, FontWeight.SemiBold),
        titleSmall = t.titleSmall.g(0.0, FontWeight.SemiBold),
        bodyLarge = t.bodyLarge.g(), bodyMedium = t.bodyMedium.g(), bodySmall = t.bodySmall.g(),
        labelLarge = t.labelLarge.g(0.0), labelMedium = t.labelMedium.g(0.0), labelSmall = t.labelSmall.g(0.02),
    )
}
