/**
 * 自建组件模板（Tier 3）—— 复制本目录为 src/custom/<kebab-name>/ 并重命名文件。
 * _template 目录被 check-tiers.mjs 跳过，不需要登记。
 *
 * 登记步骤：
 *   1. 在 packages/ui/tiers.json 追加 { id, name, tier: 3, path: "packages/ui/src/custom/<kebab-name>/",
 *      reason(≥10 字), tonic_version_checked, approved_by: "human:<name>", approved_at }
 *   2. 在 src/custom/index.ts 导出
 *   3. node scripts/check-tiers.mjs 通过
 */

import type { ReactNode } from "react";

export interface ComponentNameProps {
  children?: ReactNode;
  "data-testid"?: string;
}

export function ComponentName({ children, "data-testid": testid = "uiflow-component-name" }: ComponentNameProps) {
  return (
    <div data-testid={testid} style={{ fontFamily: "var(--uiflow-font-family)", color: "var(--uiflow-color-text)" }}>
      {children}
    </div>
  );
}
