/**
 * EmptyState（Tier 3）—— Tonic 风格自建组件。
 * 登记于 packages/ui/tiers.json#empty-state；批准人 human:vince_ding。
 * 风格只引用 design/tokens.css 的变量，不硬编码颜色与间距。
 */

import type { ReactNode } from "react";

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  /** 空态的下一步操作，例如「新建」 */
  action?: ReactNode;
  "data-testid"?: string;
}

export function EmptyState({ title, description, action, "data-testid": testid = "uiflow-empty-state" }: EmptyStateProps) {
  return (
    <div
      data-testid={testid}
      role="status"
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: "var(--uiflow-space-3)",
        padding: "var(--uiflow-space-8)",
        color: "var(--uiflow-color-text-muted)",
        background: "var(--uiflow-color-bg-muted)",
        borderRadius: "var(--uiflow-radius-lg)",
        fontFamily: "var(--uiflow-font-family)",
        transition: "var(--uiflow-transition-base)",
      }}
    >
      <div style={{ fontSize: "var(--uiflow-font-size-lg)", color: "var(--uiflow-color-text)" }}>{title}</div>
      {description ? <div style={{ fontSize: "var(--uiflow-font-size-md)" }}>{description}</div> : null}
      {action ? <div style={{ marginTop: "var(--uiflow-space-2)" }}>{action}</div> : null}
    </div>
  );
}
