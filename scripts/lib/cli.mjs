// 极简命令行参数解析与输出工具。

export function parseArgs(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const eq = a.indexOf("=");
      if (eq !== -1) {
        args[a.slice(2, eq)] = a.slice(eq + 1);
      } else if (argv[i + 1] !== undefined && !argv[i + 1].startsWith("--")) {
        args[a.slice(2)] = argv[++i];
      } else {
        args[a.slice(2)] = true;
      }
    } else {
      args._.push(a);
    }
  }
  return args;
}

export function ok(msg) {
  console.log(`✓ ${msg}`);
}

export function warn(msg) {
  console.warn(`! ${msg}`);
}

export function fail(msg, code = 1) {
  console.error(`✗ ${msg}`);
  process.exit(code);
}

export function usage(text, code = 2) {
  console.error(text);
  process.exit(code);
}
