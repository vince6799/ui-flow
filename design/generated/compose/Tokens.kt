// 由 design/tokens.json 生成，请勿手改；修改令牌请编辑 design/tokens.json 后运行 node scripts/gen-tokens.mjs
package com.uiflow.tokens

import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

object UiFlowTokens {
    val colorPrimary = Color(0xFF2F6FED)
    val colorPrimaryHover = Color(0xFF1D5AD6)
    val colorPrimaryActive = Color(0xFF174BB3)
    val colorBg = Color(0xFFFFFFFF)
    val colorBgMuted = Color(0xFFF5F7FA)
    val colorBorder = Color(0xFFD9DEE6)
    val colorText = Color(0xFF1F2937)
    val colorTextMuted = Color(0xFF6B7280)
    val colorSuccess = Color(0xFF1F9D55)
    val colorWarning = Color(0xFFD97706)
    val colorDanger = Color(0xFFDC2626)
    val colorFocus = Color(0xFF93C5FD)
    object Dark {
        val colorBg = Color(0xFF111827)
        val colorBgMuted = Color(0xFF1F2937)
        val colorBorder = Color(0xFF374151)
        val colorText = Color(0xFFF9FAFB)
        val colorTextMuted = Color(0xFF9CA3AF)
        val colorPrimary = Color(0xFF60A5FA)
    }
    val space1 = 4.dp
    val space2 = 8.dp
    val space3 = 12.dp
    val space4 = 16.dp
    val space6 = 24.dp
    val space8 = 32.dp
    val radiusSm = 4.dp
    val radiusMd = 6.dp
    val radiusLg = 8.dp
    const val fontFamily = "\"Inter\", \"PingFang SC\", \"Microsoft YaHei\", system-ui, sans-serif"
    val fontSizeXs = 12.sp
    val fontSizeSm = 13.sp
    val fontSizeMd = 14.sp
    val fontSizeLg = 16.sp
    const val lineHeight: Float = 1.5f
    const val transitionFast = "120ms ease-out"
    const val transitionBase = "200ms ease-out"
}
