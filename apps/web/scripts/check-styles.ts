import { existsSync, globSync, readFileSync } from "node:fs";
import { preprocessCSS, resolveConfig } from "vite";

/**
 * Checks who owns each style. TypeScript accepts any name read from a CSS module,
 * so a missing or unused class, or a module read by another component, passes
 * every other check.
 */
const root = `${import.meta.dirname}/../src`;
const config = await resolveConfig({ configFile: false, root, logLevel: "error" }, "build");
const problems: string[] = [];

const read = (path: string) => readFileSync(`${root}/${path}`, "utf8");

async function classesIn(path: string): Promise<Set<string>> {
  // The module suffix makes Vite list the classes, for a global stylesheet too.
  const asModule = path.replace(/(\.module)?\.css$/, ".module.css");
  const { modules } = await preprocessCSS(read(path), `${root}/${asModule}`, config);
  // Vite lists keyframes among the classes.
  const keyframes = new Set([...read(path).matchAll(/@keyframes (\w+)/g)].map((match) => match[1]));
  return new Set(Object.keys(modules ?? {}).filter((name) => !keyframes.has(name)));
}

const sources = globSync("**/*.{ts,tsx}", { cwd: root }).map((path) => ({ path, code: read(path) }));

for (const sheet of globSync("**/*.css", { cwd: root })) {
  if (!sheet.startsWith("styles/") && !sheet.endsWith(".module.css")) {
    problems.push(`${sheet}: name it after its component, as Component.module.css`);
  }
}

for (const sheet of globSync("**/*.module.css", { cwd: root })) {
  const owner = [".tsx", ".ts"]
    .map((end) => sheet.replace(".module.css", end))
    .find((path) => existsSync(`${root}/${path}`));
  for (const { path, code } of sources) {
    if (path !== owner && importsSheet(path, code, sheet)) {
      problems.push(`${path}: imports ${sheet}, which belongs to ${owner ?? "no component"}`);
    }
  }
  if (!owner) {
    problems.push(`${sheet}: no component of the same name owns it`);
    continue;
  }
  const code = read(owner);
  const defined = await classesIn(sheet);
  const used = new Set([...code.matchAll(/\bstyles\.(\w+)/g)].map((match) => match[1] ?? ""));
  for (const name of used) if (!defined.has(name)) problems.push(`${owner}: ${sheet} has no class "${name}"`);
  // A name computed at run time, as in styles[size], can be any class of the module.
  if (code.includes("styles[")) continue;
  for (const name of defined) if (!used.has(name)) problems.push(`${sheet}: nothing uses ".${name}"`);
}

const utilities = await classesIn("styles/utilities.css");
const literals = new Set<string>();
for (const { path, code } of sources.filter((source) => source.path.endsWith(".tsx"))) {
  for (const [, plain, list] of code.matchAll(/\bclass=(?:"([^"]*)"|\{\[([^\]]*)\]\})/g)) {
    const text =
      plain ??
      [...(list ?? "").replaceAll(/=== "[^"]*"/g, "").matchAll(/"([^"]*)"/g)]
        .map((match) => match[1])
        .join(" ");
    for (const name of text.split(/\s+/).filter(Boolean)) {
      literals.add(name);
      if (!utilities.has(name)) problems.push(`${path}: "${name}" is not a utility in styles/utilities.css`);
    }
  }
}
for (const name of utilities)
  if (!literals.has(name)) problems.push(`styles/utilities.css: nothing uses ".${name}"`);
for (const sheet of ["styles/global.css", "styles/tokens.css"]) {
  for (const name of await classesIn(sheet))
    problems.push(`${sheet}: ".${name}" belongs in its component's module`);
}

// The sheets of the kit read the tokens this app sets for it.
const kitTheme = new URL(".", import.meta.resolve("@risinghq/ui/theme/tokens.css"));
const kit = globSync("*.css", { cwd: kitTheme }).map((sheet) =>
  readFileSync(new URL(sheet, kitTheme), "utf8"),
);
const everything = [
  ...sources.map(({ code }) => code),
  ...globSync("**/*.css", { cwd: root }).map(read),
  ...kit,
].join("\n");
for (const [, token] of read("styles/tokens.css").matchAll(/^ +(--[\w-]+):/gm)) {
  if (!new RegExp(`var\\(${token}[,)]`).test(everything)) {
    problems.push(`styles/tokens.css: nothing reads ${token}`);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}

function importsSheet(path: string, code: string, sheet: string): boolean {
  return [...code.matchAll(/from "(\.[^"]*\.module\.css)"/g)].some(
    ([, target]) => new URL(target ?? "", `file:///${path}`).pathname === `/${sheet}`,
  );
}
