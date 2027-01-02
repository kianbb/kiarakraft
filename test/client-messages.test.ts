import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { test } from 'node:test';
import ts from 'typescript';
import en from '../locales/en.json';
import fa from '../locales/fa.json';

const entries = readdirSync('app', { recursive: true, encoding: 'utf8' })
  .filter(file =>
    /(^|\/)(page|layout|loading|template|(global-)?(error|not-found))\.tsx$/.test(
      file
    )
  )
  .map(file => join('app', file));
const program = ts.createProgram([...entries, 'instrumentation-client.ts'], {
  jsx: ts.JsxEmit.Preserve,
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  paths: { '@/*': ['./*'] },
  baseUrl: process.cwd(),
  types: [],
  strict: true,
});
const checker = program.getTypeChecker();

function entry(path: string) {
  const source = program.getSourceFile(path);
  assert.ok(source, path);
  return source;
}

function dependencies(source: ts.SourceFile, staticOnly = false) {
  const files: ts.SourceFile[] = [];
  const hooks = new Set<string>();
  const imports: string[] = [];
  function add(specifier: ts.Expression) {
    if (!ts.isStringLiteral(specifier)) return;
    const name = specifier.text;
    imports.push(name);
    if (!/^(\.|@\/)/.test(name) || /\.(css|json)$/.test(name)) return;
    const file = checker.getSymbolAtLocation(specifier)?.valueDeclaration;
    assert.ok(
      file && ts.isSourceFile(file),
      `${source.fileName}: unresolved ${name}`
    );
    files.push(file);
  }
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) && !node.importClause?.isTypeOnly) {
      const bindings = node.importClause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        if (
          bindings.elements.length &&
          bindings.elements.every(e => e.isTypeOnly)
        )
          return;
        for (const binding of bindings.elements) {
          if ((binding.propertyName ?? binding.name).text === 'useTranslations')
            hooks.add(binding.name.text);
        }
      }
      add(node.moduleSpecifier);
    } else if (
      ts.isExportDeclaration(node) &&
      !node.isTypeOnly &&
      node.moduleSpecifier
    ) {
      add(node.moduleSpecifier);
    } else if (
      ts.isCallExpression(node) &&
      ((!staticOnly && node.expression.kind === ts.SyntaxKind.ImportKeyword) ||
        (ts.isIdentifier(node.expression) &&
          node.expression.text === 'require'))
    ) {
      add(node.arguments[0]);
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return { files, imports, hooks };
}

function graph(root: ts.SourceFile, staticOnly = false) {
  const seen = new Set<ts.SourceFile>();
  const clients = new Set<ts.SourceFile>();
  const imports = new Set<string>();
  function walk(source: ts.SourceFile, client: boolean) {
    const first = source.statements[0];
    const directive =
      first &&
      ts.isExpressionStatement(first) &&
      ts.isStringLiteral(first.expression)
        ? first.expression.text
        : '';
    if (directive === 'use server') return;
    client ||= directive === 'use client';
    // Shared components can run in either environment, depending on their importer.
    if ((client ? clients : seen).has(source)) return;
    seen.add(source);
    if (client) clients.add(source);
    const deps = dependencies(source, staticOnly);
    for (const name of deps.imports) imports.add(name);
    for (const file of deps.files) walk(file, client);
  }
  walk(root, false);
  return { seen, clients, imports };
}

function requiredGroups(source: ts.SourceFile) {
  const groups = new Set<string>();
  const { hooks } = dependencies(source);
  function visit(node: ts.Node) {
    if (
      ts.isCallExpression(node) &&
      (hooks.has(node.expression.getText()) ||
        (ts.isPropertyAccessExpression(node.expression) &&
          node.expression.name.text === 'useTranslations'))
    ) {
      const arg = node.arguments[0];
      assert.ok(arg, `${source.fileName}: expected a translation namespace`);
      // Resolve computed namespaces such as page and kind from their literal unions.
      const type = checker.getTypeAtLocation(arg);
      for (const member of type.isUnion() ? type.types : [type]) {
        assert.ok(
          member.isStringLiteral(),
          `${source.fileName}: unresolved ${node.getText()}`
        );
        groups.add(member.value.split('.')[0]);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(source);
  return groups;
}

function providedGroups(layout: ts.SourceFile) {
  const groups: string[] = [];
  function visit(node: ts.Node) {
    if (ts.isJsxAttribute(node) && node.name.getText() === 'messages') {
      const value = node.initializer;
      assert.ok(
        value &&
          ts.isJsxExpression(value) &&
          value.expression &&
          ts.isObjectLiteralExpression(value.expression),
        `${layout.fileName}: pass an explicit subset of messages`
      );
      for (const property of value.expression.properties) {
        assert.ok(ts.isShorthandPropertyAssignment(property), layout.fileName);
        const group = property.name.text;
        assert.ok(Object.hasOwn(fa, group) && Object.hasOwn(en, group), group);
        groups.push(group);
      }
    }
    ts.forEachChild(node, visit);
  }
  visit(layout);
  return groups;
}

test('public layouts exclude seller, operator and legal dictionaries', () => {
  for (const path of entries) {
    if (!path.endsWith('/layout.tsx') || /\/(seller|admin|legal)\//.test(path))
      continue;
    for (const group of providedGroups(entry(path))) {
      assert.ok(
        ![
          'seller',
          'admin',
          'operatorOrders',
          'terms',
          'privacy',
          'shipping',
          'refunds',
        ].includes(group),
        `${path} includes ${group}`
      );
    }
  }
});

test('shared layout imports stay free of dialogs, selects and Zod', () => {
  const { seen, imports } = graph(entry('app/[locale]/layout.tsx'));
  for (const file of seen)
    assert.doesNotMatch(file.fileName, /ui\/(dialog|select)\.tsx$/);
  for (const name of imports)
    assert.doesNotMatch(name, /^(zod(\/|$)|@radix-ui\/react-(dialog|select)$)/);
});

test('Sentry stays out of client instrumentation, the shared layout and client components', () => {
  const checked = new Set<ts.SourceFile>();
  for (const path of ['instrumentation-client.ts', ...entries]) {
    const { seen, clients } = graph(entry(path), true);
    const shared =
      path === 'instrumentation-client.ts' ||
      path === 'app/[locale]/layout.tsx';
    for (const file of shared ? seen : clients) {
      if (checked.has(file)) continue;
      checked.add(file);
      for (const name of dependencies(file, true).imports)
        assert.doesNotMatch(name, /^@sentry\//, file.fileName);
    }
  }
});

test('each client translation group is supplied by an enclosing layout', () => {
  const missing = [];
  for (const path of entries) {
    const { seen, clients } = graph(entry(path));
    const provided = new Set<string>();
    // Include layouts explicitly rendered by global-not-found as well as
    // filesystem ancestors. Check each layout's own imports independently.
    for (const file of seen)
      if (file.fileName.endsWith('/layout.tsx'))
        for (const group of providedGroups(file)) provided.add(group);
    for (let dir = dirname(path); dir !== '.'; dir = dirname(dir)) {
      const layout = program.getSourceFile(join(dir, 'layout.tsx'));
      if (layout)
        for (const group of providedGroups(layout)) provided.add(group);
    }
    for (const client of clients) {
      assert.doesNotMatch(
        client.text,
        /process\.env\.(?:TRANSFER_|CONTACT_RECIPIENT|CONTACT_PHONE|KK_INVITE_CODES)/,
        client.fileName
      );
      for (const group of requiredGroups(client)) {
        if (!provided.has(group))
          missing.push(
            `${path} needs ${group} for ${relative(process.cwd(), client.fileName)}`
          );
      }
    }
  }
  assert.deepEqual(missing, []);
});
