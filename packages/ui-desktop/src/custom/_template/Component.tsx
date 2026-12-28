/**
 * Tier 3 自建组件模板（desktop）—— 复制本目录为 src/custom/<kebab-name>/ 并在
 * packages/ui-desktop/tiers.json 登记（platform: "macos" | "windows" | "linux" 之一，tier: 3，含 reason 与 human 批准）。
 * _template 目录被 check-tiers.mjs 跳过，无需登记。
 */
import type { ReactNode } from "react";

export function ComponentName({ children }: { children?: ReactNode }) {
  return <div style={{ color: "var(--uiflow-color-text)", fontFamily: "var(--uiflow-font-family)" }}>{children}</div>;
}
