import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

const verbs = new Set([
  'GET',
  'HEAD',
  'OPTIONS',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]);

function directive(statements) {
  for (const statement of statements) {
    if (
      !ts.isExpressionStatement(statement) ||
      !ts.isStringLiteral(statement.expression)
    )
      break;
    if (statement.expression.text === 'use server') return true;
  }
  return false;
}

// Include aliases, destructuring (Auth.js), and exported arrow functions.
// Refuse ambiguous exports instead of silently dropping a handler.
function exportedNames(file) {
  const names = [];
  function binding(name) {
    if (ts.isIdentifier(name)) names.push(name.text);
    else
      for (const element of name.elements)
        if (element.name) binding(element.name);
  }
  for (const statement of file.statements) {
    if (ts.isExportAssignment(statement)) names.push('default');
    if (ts.isExportDeclaration(statement) && !statement.isTypeOnly) {
      const clause = statement.exportClause;
      assert.ok(
        clause && ts.isNamedExports(clause),
        'Use explicit exports in ' + file.fileName
      );
      for (const specifier of clause.elements)
        if (!specifier.isTypeOnly) names.push(specifier.name.text);
    }
    if (!statement.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword))
      continue;
    if (ts.isFunctionDeclaration(statement))
      names.push(statement.name?.text ?? 'default');
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        binding(declaration.name);
  }
  return names;
}

export function checkAccessInventory({ routes, pages, actions }) {
  const expected = [];
  // Include actions in new source directories as well as app and lib.
  const files = ts.sys.readDirectory(
    '.',
    ['.ts', '.tsx', '.js', '.jsx', '.mts', '.mjs'],
    [
      '**/node_modules',
      '**/.*',
      'node_modules.backup',
      'coverage',
      'dist',
      'build',
      'out',
      'public',
      'eval',
    ],
    ['**/*']
  );
  for (const path of files) {
    const source = readFileSync(path, 'utf8');
    const route = path.startsWith('app/') && /\/route\.[jt]sx?$/.test(path);
    if (path.startsWith('app/[locale]/') && /\/page\.[jt]sx?$/.test(path))
      expected.push('PAGE ' + path.slice(4, path.lastIndexOf('/')));
    if (!route && !source.includes('use server')) continue;
    const file = ts.createSourceFile(
      path,
      source,
      ts.ScriptTarget.Latest,
      true
    );
    const moduleActions = directive(file.statements);
    const exports = exportedNames(file);
    if (route)
      assert.ok(
        exports.some(name => verbs.has(name)),
        'No HTTP method in ' + path
      );
    for (const name of exports) {
      if (route && verbs.has(name))
        expected.push(name + ' ' + path.slice(4, path.lastIndexOf('/')));
      if (moduleActions) expected.push(path + '#' + name);
    }
    function visit(node) {
      if (
        ts.isFunctionLike(node) &&
        node.body &&
        ts.isBlock(node.body) &&
        directive(node.body.statements)
      ) {
        const name = node.name ?? node.parent.name;
        assert.ok(name, 'Name inline actions for the access table in ' + path);
        expected.push(path + '#' + name.getText(file));
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
  const covered = [
    ...routes.map(([method, path]) => method + ' ' + path),
    ...pages.map(([path]) => 'PAGE [locale]' + (path ? '/' + path : '')),
    ...actions.map(([name]) => name),
  ];
  assert.deepEqual(
    covered.sort(),
    expected.sort(),
    'Update docs/access.md and the HTTP access matrix'
  );
}
