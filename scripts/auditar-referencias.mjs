import { readdirSync, readFileSync } from "node:fs";
import { resolve, relative } from "node:path";
import ts from "typescript";

const root = process.cwd();
const scan = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name);
    return entry.isDirectory() ? scan(path) : /\.[cm]?[jt]sx?$/.test(path) ? [path] : [];
  });
const files = [...scan(resolve("src")), ...scan(resolve("tests"))];
const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, root).options;
const graph = new Map();
for (const file of files) {
  const source = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
  );
  const deps = [];
  function visit(node) {
    let specifier;
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node))
      specifier = node.moduleSpecifier;
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword)
      specifier = node.arguments[0];
    if (specifier && ts.isStringLiteral(specifier)) {
      const found = ts.resolveModuleName(specifier.text, file, options, ts.sys).resolvedModule;
      if (found) deps.push(resolve(found.resolvedFileName));
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  graph.set(file, deps);
}
const reached = new Set();
function visit(file) {
  if (reached.has(file)) return;
  reached.add(file);
  for (const dep of graph.get(file) ?? []) visit(dep);
}
for (const file of files) {
  const path = relative(root, file).replaceAll("\\", "/");
  if (
    path.startsWith("src/routes/") ||
    path.startsWith("tests/") ||
    /^src\/(router|start|server)\./.test(path)
  )
    visit(file);
}
console.log(
  JSON.stringify(
    files.map((file) => ({
      file: relative(root, file).replaceAll("\\", "/"),
      classification: reached.has(file) ? "A" : "C",
      references: files
        .filter((other) => graph.get(other)?.includes(file))
        .map((other) => relative(root, other).replaceAll("\\", "/")),
    })),
    null,
    2,
  ),
);
