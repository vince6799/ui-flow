// 组件层级查询（运行时只读），数据来源 packages/ui/tiers.json。
// 业务代码与 Skill 用它判断某个组件来自哪一层，避免散落的硬编码。

import tiers from "../tiers.json";

export type Tier = 1 | 2 | 3;

export const TIERS = Object.freeze({
  1: "Tonic UI v3",
  2: "AntD Adapter",
  3: "Tonic-style Custom",
});

export interface TierRecord {
  id: string;
  name: string;
  tier: Tier;
  path: string;
  reason?: string;
  approved_by?: string;
  approved_at?: string;
  replacement_plan?: string;
}

export const TIER_REGISTRY: readonly TierRecord[] = (tiers.components ?? []).map((c) => ({ ...c, tier: Number(c.tier) as Tier }));

/** 按组件名查层级；未登记返回 null（业务侧应视为不可用）。 */
export function getTier(componentName: string): Tier | null {
  return TIER_REGISTRY.find((c) => c.name === componentName)?.tier ?? null;
}

export function listTiers(): ReadonlyArray<TierRecord> {
  return TIER_REGISTRY;
}
