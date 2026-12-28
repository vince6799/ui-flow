#!/usr/bin/env node
// 令牌生成器：design/tokens.json 是唯一真源，生成各平台产物：
//   design/tokens.css                       （CSS 变量，供 web/Tauri 使用；已是生成物，勿手改）
//   design/generated/swift/Tokens.swift     （SwiftUI）
//   design/generated/compose/Tokens.kt      （Jetpack Compose）
//   design/generated/winui/Tokens.xaml      （WinUI ResourceDictionary）
//   design/generated/rn/tokens.ts           （React Native）
//
// 用法：node scripts/gen-tokens.mjs [--root <repo>] [--check]
//   --check  只校验生成物是否与 tokens.json 一致（CI 用），不写入

import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fail, ok, parseArgs } from "./lib/cli.mjs";
import { resolveRoot } from "./lib/paths.mjs";

export const TOKEN_OUTPUTS = Object.freeze({
  css: "design/tokens.css",
  swift: "design/generated/swift/Tokens.swift",
  kotlin: "design/generated/compose/Tokens.kt",
  xaml: "design/generated/winui/Tokens.xaml",
  rn: "design/generated/rn/tokens.ts",
});

const HEADER = "由 design/tokens.json 生成，请勿手改；修改令牌请编辑 design/tokens.json 后运行 node scripts/gen-tokens.mjs";

const camel = (key) => key.split(/[-_]/).map((s, i) => (i ? s[0].toUpperCase() + s.slice(1) : s)).join("");
const digits = (v) => String(parseFloat(v));
const hexRgb = (hex) => {
  const m = /^#([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1], 16);
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255 };
};
const xmlEsc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const hex6ToArgb = (hex) => (/^#[0-9a-f]{6}$/i.test(hex) ? `#FF${hex.slice(1).toUpperCase()}` : hex);

function renderCss({ tokens, dark }) {
  const lines = [`/* ui-flow 设计令牌 —— ${HEADER}`, " * 受保护：任何修改需要 PR 带 design-tokens 标签（.github/CODEOWNERS）。", " */", "", ":root {"];
  for (const [k, v] of Object.entries(tokens)) lines.push(`  --uiflow-${k}: ${v};`);
  lines.push("}", "");
  if (dark && Object.keys(dark).length) {
    lines.push('[data-uiflow-color-mode="dark"] {');
    for (const [k, v] of Object.entries(dark)) lines.push(`  --uiflow-${k}: ${v};`);
    lines.push("}", "");
  }
  return lines.join("\n");
}

function renderSwift({ tokens, dark }) {
  const out = [`// ${HEADER}`, "import SwiftUI", "", "public enum UiFlowTokens {"];
  out.push("    public enum Colors {");
  for (const [k, v] of Object.entries(tokens)) {
    if (!k.startsWith("color-")) continue;
    const rgb = hexRgb(v);
    out.push(`        public static let ${camel(k.slice(6))} = Color(red: ${(rgb.r / 255).toFixed(3)}, green: ${(rgb.g / 255).toFixed(3)}, blue: ${(rgb.b / 255).toFixed(3)})`);
  }
  out.push("    }", "    public enum DarkColors {");
  for (const [k, v] of Object.entries(dark ?? {})) {
    if (!k.startsWith("color-")) continue;
    const rgb = hexRgb(v);
    if (rgb) out.push(`        public static let ${camel(k.slice(6))} = Color(red: ${(rgb.r / 255).toFixed(3)}, green: ${(rgb.g / 255).toFixed(3)}, blue: ${(rgb.b / 255).toFixed(3)})`);
  }
  out.push("    }");
  for (const [k, v] of Object.entries(tokens)) {
    if (/^(space|radius|font-size)-/.test(k)) {
      const numeric = /px$/.test(v);
      out.push(`    public static let ${camel(k)}: CGFloat = ${numeric ? digits(v) : 0} // ${v}`);
    } else if (k === "line-height") {
      out.push(`    public static let lineHeight: CGFloat = ${v}`);
    } else if (k === "font-family") {
      const plain = String(v).replace(/["\\]/g, "").split(",").map((s) => s.trim()).join(", ");
      out.push(`    public static let fontFamily = "${plain.replace(/"/g, '\\"')}"`);
    } else if (k.startsWith("transition-")) {
      out.push(`    public static let ${camel(k)} = "${v}"`);
    }
  }
  out.push("}", "");
  return out.join("\n");
}

function renderKotlin({ tokens, dark }) {
  const out = [`// ${HEADER}`, "package com.uiflow.tokens", "", "import androidx.compose.ui.graphics.Color", "import androidx.compose.ui.unit.dp", "import androidx.compose.ui.unit.sp", "", "object UiFlowTokens {"];
  const argb = (v) => `0x${hex6ToArgb(v).replace(/^#/, "")}`;
  for (const [k, v] of Object.entries(tokens)) {
    if (k.startsWith("color-")) out.push(`    val ${camel(k)} = Color(${argb(v)})`);
  }
  out.push("    object Dark {");
  for (const [k, v] of Object.entries(dark ?? {})) {
    if (k.startsWith("color-")) out.push(`        val ${camel(k)} = Color(${argb(v)})`);
  }
  out.push("    }");
  for (const [k, v] of Object.entries(tokens)) {
    if (/^(space|radius)-/.test(k)) out.push(`    val ${camel(k)} = ${digits(v)}.dp`);
    else if (/^font-size-/.test(k)) out.push(`    val ${camel(k)} = ${digits(v)}.sp`);
    else if (k === "line-height") out.push(`    const val lineHeight: Float = ${v}f`);
    else if (k === "font-family") out.push(`    const val fontFamily = "${String(v).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`);
    else if (k.startsWith("transition-")) out.push(`    const val ${camel(k)} = "${v}"`);
  }
  out.push("}", "");
  return out.join("\n");
}

function renderXaml({ tokens, dark }) {
  const out = [
    `<!-- ${HEADER} -->`,
    '<ResourceDictionary xmlns="http://schemas.microsoft.com/winfx/2006/xaml/presentation" xmlns:x="http://schemas.microsoft.com/winfx/2006/xaml">',
  ];
  for (const [k, v] of Object.entries(tokens)) {
    if (k.startsWith("color-")) out.push(`    <Color x:Key="UiFlow${camel(k).replace(/^./, (c) => c.toUpperCase())}">${hex6ToArgb(v)}</Color>`);
  }
  for (const [k, v] of Object.entries(dark ?? {})) {
    if (k.startsWith("color-")) out.push(`    <Color x:Key="UiFlowDark${camel(k.slice(6)).replace(/^./, (c) => c.toUpperCase())}">${hex6ToArgb(v)}</Color>`);
  }
  for (const [k, v] of Object.entries(tokens)) {
    const keyName = `UiFlow${camel(k).replace(/^./, (c) => c.toUpperCase())}`;
    if (/^(space|radius)-/.test(k) || /^font-size-/.test(k) || k === "line-height") out.push(`    <x:Double x:Key="${keyName}">${digits(v)}</x:Double>`);
    else if (k === "font-family" || k.startsWith("transition-") || k.startsWith("shadow-")) out.push(`    <x:String x:Key="${keyName}">${xmlEsc(v)}</x:String>`);
  }
  out.push("</ResourceDictionary>", "");
  return out.join("\n");
}

function renderRn({ tokens, dark }) {
  const out = [
    `// ${HEADER}`,
    `export const tokens = {`,
    ...Object.entries(tokens).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`),
    `} as const;`,
    "",
    `export const darkTokens = {`,
    ...Object.entries(dark ?? {}).map(([k, v]) => `  ${JSON.stringify(k)}: ${JSON.stringify(v)},`),
    `} as const;`,
    "",
    `export type UiFlowTokenName = keyof typeof tokens;`,
    "",
  ];
  return out.join("\n");
}

export function renderTokens(tokensJson) {
  const data = { tokens: tokensJson.tokens ?? {}, dark: tokensJson.dark ?? {} };
  return {
    [TOKEN_OUTPUTS.css]: renderCss(data),
    [TOKEN_OUTPUTS.swift]: renderSwift(data),
    [TOKEN_OUTPUTS.kotlin]: renderKotlin(data),
    [TOKEN_OUTPUTS.xaml]: renderXaml(data),
    [TOKEN_OUTPUTS.rn]: renderRn(data),
  };
}

export async function loadTokensJson(root) {
  const file = path.join(root, "design/tokens.json");
  return JSON.parse(await readFile(file, "utf8"));
}

export async function checkTokens(root) {
  const outputs = renderTokens(await loadTokensJson(root));
  const problems = [];
  for (const [rel, want] of Object.entries(outputs)) {
    const got = await readFile(path.join(root, rel), "utf8").catch(() => null);
    if (got === null) problems.push(`缺少生成物 ${rel}`);
    else if (got !== want) problems.push(`${rel} 与 design/tokens.json 不一致（运行 node scripts/gen-tokens.mjs 重新生成）`);
  }
  return { ok: problems.length === 0, problems, count: Object.keys(outputs).length };
}

export async function writeTokens(root) {
  const outputs = renderTokens(await loadTokensJson(root));
  for (const [rel, content] of Object.entries(outputs)) {
    await mkdir(path.dirname(path.join(root, rel)), { recursive: true });
    await writeFile(path.join(root, rel), content);
  }
  return Object.keys(outputs).length;
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${path.resolve(process.argv[1])}`).href;
if (isMain) {
  const args = parseArgs(process.argv.slice(2));
  const root = resolveRoot(args.root);
  if (args.check) {
    const r = await checkTokens(root);
    if (r.ok) ok(`令牌生成物一致（${r.count} 个产物 ← design/tokens.json）`);
    else {
      console.error(`✗ 令牌生成物过期（${r.problems.length}）：`);
      for (const p of r.problems) console.error(`    ${p}`);
      fail("运行 node scripts/gen-tokens.mjs 重新生成并提交");
    }
  } else {
    const n = await writeTokens(root);
    ok(`已从 design/tokens.json 生成 ${n} 个产物（tokens.css · swift · compose · winui · rn）`);
  }
}
