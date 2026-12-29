import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';

/** Node accepts some unbound globals that WebView rejects. Guard production adapter wiring too. */
describe('browser scheduler adapter boundaries', () => {
    it('does not pass bare browser scheduling methods into application ports', () => {
        const root = path.resolve('src/app'), failures: string[] = [];
        const methods = new Set(['requestAnimationFrame', 'cancelAnimationFrame', 'requestIdleCallback', 'cancelIdleCallback', 'queueMicrotask', 'setTimeout', 'clearTimeout']);
        const walk = (directory: string) => {
            for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
                if (entry.name === '__tests__') continue;
                const file = path.join(directory, entry.name);
                if (entry.isDirectory()) { walk(file); continue; }
                if (!/\.tsx?$/.test(file) || /\.test\.tsx?$/.test(file)) continue;
                const source = ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), ts.ScriptTarget.Latest, true);
                const visit = (node: ts.Node) => {
                    const value = ts.isPropertyAssignment(node) ? node.initializer : ts.isShorthandPropertyAssignment(node) ? node.name : null;
                    if (value && ((ts.isIdentifier(value) && methods.has(value.text)) || (ts.isPropertyAccessExpression(value) &&
                        ['window', 'globalThis', 'self'].includes(value.expression.getText(source)) && methods.has(value.name.text)))) {
                        failures.push(`${path.relative(root, file)}:${source.getLineAndCharacterOfPosition(node.getStart()).line + 1}`);
                    }
                    ts.forEachChild(node, visit);
                };
                visit(source);
            }
        };
        walk(root); expect(failures).toEqual([]);
    });
});
