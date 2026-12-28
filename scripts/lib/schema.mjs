// 零依赖的 JSON Schema 子集校验器。
// 支持：type / enum / const / required / properties / additionalProperties /
//       items / minItems / maxItems / minLength / pattern / minimum / maximum /
//       $ref(本地 #/$defs/...) / oneOf / if-then-else。
// 只用于 specs/_schemas 下的协议 Schema，不追求完整 JSON Schema 实现。

function isPlainObject(v) {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function typeName(v) {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

function matchesType(type, data) {
  switch (type) {
    case "object": return isPlainObject(data);
    case "array": return Array.isArray(data);
    case "string": return typeof data === "string";
    case "integer": return Number.isInteger(data);
    case "number": return typeof data === "number";
    case "boolean": return typeof data === "boolean";
    case "null": return data === null;
    default: return false;
  }
}

export function resolveRef(root, ref) {
  if (!ref.startsWith("#/")) throw new Error(`不支持的 $ref：${ref}`);
  let node = root;
  for (const seg of ref.slice(2).split("/")) {
    node = node?.[seg.replace(/~1/g, "/").replace(/~0/g, "~")];
  }
  if (node === undefined) throw new Error(`无法解析 $ref：${ref}`);
  return node;
}

/**
 * @returns {string[]} 错误列表；空数组表示校验通过
 */
export function validate(schema, data, root = schema, path = "$") {
  const errors = [];
  const err = (msg) => errors.push(`${path}: ${msg}`);

  if (schema.$ref) return validate(resolveRef(root, schema.$ref), data, root, path);

  if (schema.allOf) {
    for (const s of schema.allOf) errors.push(...validate(s, data, root, path));
    return errors;
  }

  if (schema.oneOf) {
    const matched = schema.oneOf.filter((s) => validate(s, data, root, path).length === 0);
    if (matched.length !== 1) err(`oneOf 需要恰好匹配一个分支，实际匹配 ${matched.length} 个`);
    return errors;
  }

  if (schema.const !== undefined && data !== schema.const) {
    err(`期望常量 ${JSON.stringify(schema.const)}，实际 ${JSON.stringify(data)}`);
  }
  if (schema.enum && !schema.enum.some((v) => v === data)) {
    err(`期望 ${JSON.stringify(schema.enum)} 之一，实际 ${JSON.stringify(data)}`);
  }
  if (schema.type) {
    const types = Array.isArray(schema.type) ? schema.type : [schema.type];
    if (!types.some((t) => matchesType(t, data))) {
      err(`期望类型 ${types.join("|")}，实际 ${typeName(data)}`);
      return errors;
    }
  }

  if (typeof data === "string") {
    if (schema.minLength !== undefined && data.length < schema.minLength) {
      err(`长度 ${data.length} < minLength ${schema.minLength}`);
    }
    if (schema.pattern && !new RegExp(schema.pattern).test(data)) {
      err(`不匹配正则 ${schema.pattern}`);
    }
  }
  if (typeof data === "number") {
    if (schema.minimum !== undefined && data < schema.minimum) err(`${data} < minimum ${schema.minimum}`);
    if (schema.maximum !== undefined && data > schema.maximum) err(`${data} > maximum ${schema.maximum}`);
  }
  if (Array.isArray(data)) {
    if (schema.minItems !== undefined && data.length < schema.minItems) err(`元素数 ${data.length} < minItems ${schema.minItems}`);
    if (schema.uniqueItems === true && new Set(data.map((x) => JSON.stringify(x))).size !== data.length) err("数组元素必须唯一（uniqueItems）");
    if (schema.maxItems !== undefined && data.length > schema.maxItems) err(`元素数 ${data.length} > maxItems ${schema.maxItems}`);
    if (schema.items) data.forEach((item, i) => errors.push(...validate(schema.items, item, root, `${path}[${i}]`)));
  }
  if (isPlainObject(data)) {
    for (const k of schema.required ?? []) if (!(k in data)) err(`缺少必填字段 "${k}"`);
    for (const [k, sub] of Object.entries(schema.properties ?? {})) {
      if (k in data) errors.push(...validate(sub, data[k], root, `${path}.${k}`));
    }
    if (schema.minProperties !== undefined && Object.keys(data).length < schema.minProperties) err(`属性数 ${Object.keys(data).length} < minProperties ${schema.minProperties}`);
    if (schema.additionalProperties === false) {
      for (const k of Object.keys(data)) if (!(k in (schema.properties ?? {}))) err(`出现未定义字段 "${k}"`);
    }
    if (schema.if) {
      if (validate(schema.if, data, root, path).length === 0) {
        if (schema.then) errors.push(...validate(schema.then, data, root, path));
      } else if (schema.else) {
        errors.push(...validate(schema.else, data, root, path));
      }
    }
  }
  return errors;
}

export async function loadSchema(name) {
  const { readFile } = await import("node:fs/promises");
  return JSON.parse(await readFile(new URL(`../../specs/_schemas/${name}`, import.meta.url), "utf8"));
}
