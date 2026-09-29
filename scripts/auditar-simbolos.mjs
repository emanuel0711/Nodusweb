import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, relative } from "node:path";
import ts from "typescript";

const root = process.cwd();
const scan = (dir) =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = resolve(dir, entry.name);
    return entry.isDirectory() ? scan(file) : /\.[cm]?[jt]sx?$/.test(file) ? [file] : [];
  });
const files = ["src", "tests", "scripts"].flatMap(scan);
files.push(
  ...readdirSync(root)
    .filter((name) => /\.[cm]?[jt]s$/.test(name))
    .map((name) => resolve(name)),
);
const config = ts.readConfigFile("tsconfig.json", ts.sys.readFile);
const options = ts.parseJsonConfigFileContent(config.config, ts.sys, root).options;
const program = ts.createProgram(files, { ...options, allowJs: true, noEmit: true });
const checker = program.getTypeChecker();
const declarations = [];
const refs = new Map();
const texts = files.map((file) => [file, readFileSync(file, "utf8")]);
function symbol(node) {
  if (ts.isShorthandPropertyAssignment(node.parent)) {
    return checker.getShorthandAssignmentValueSymbol(node.parent);
  }
  const found = checker.getSymbolAtLocation(node);
  return found && found.flags & ts.SymbolFlags.Alias ? checker.getAliasedSymbol(found) : found;
}
for (const file of files) {
  const source = program.getSourceFile(file);
  if (!source) continue;
  function visit(node) {
    if (ts.isIdentifier(node)) {
      const found = symbol(node);
      if (found) {
        const locations = refs.get(found) || [];
        locations.push({ file, pos: node.getStart() });
        refs.set(found, locations);
      }
    }
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isVariableDeclaration(node) ||
        ts.isInterfaceDeclaration(node) ||
        ts.isTypeAliasDeclaration(node) ||
        ts.isClassDeclaration(node) ||
        ts.isEnumDeclaration(node)) &&
      node.name &&
      ts.isIdentifier(node.name)
    ) {
      declarations.push({ file, source, node, symbol: symbol(node.name) });
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
}
const result = declarations.map(({ file, source, node, symbol: found }) => {
  const references = (refs.get(found) || []).filter(
    (ref) => ref.file !== file || ref.pos !== node.name.getStart(),
  );
  // Segunda revisão conservadora: usos textuais podem ser exports, JSX, configuração ou testes de fonte.
  const textual = texts.filter(([other, text]) => other !== file && text.includes(node.name.text));
  const framework =
    /(?:routes|integrations)[\\/]/.test(file) ||
    /(?:config|server|start|router)\./.test(file) ||
    /routeTree\.gen\.ts$/.test(file);
  const classification = references.length ? "A" : textual.length || framework ? "B" : "C";
  return {
    file: relative(root, file).replaceAll("\\", "/"),
    line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
    name: node.name.text,
    kind: ts.SyntaxKind[node.kind],
    classification,
    references: references.length,
    secondReview: textual.map(([path]) => relative(root, path).replaceAll("\\", "/")),
  };
});
writeFileSync("docs/auditorias/auditoria-simbolos.json", JSON.stringify(result, null, 2));
console.log(
  JSON.stringify(
    result.reduce((counts, item) => {
      counts[item.classification] = (counts[item.classification] || 0) + 1;
      return counts;
    }, {}),
  ),
);
// Referências não garantem alcance em produção. Cruzar com a saída do auditor de referências.
// Nenhum C vira D automaticamente; contratos externos não aparecem no grafo local.
