import { readFileSync } from 'node:fs';

// hazard: a successful Trivy invocation can still skip an unsupported lock.
// Compare the resolved name and version of every external package, including dev.
const [, , file, report] = process.argv;
const bun = file === 'bun.lock';
const input = readFileSync(file, 'utf8');
const { packages } = JSON.parse(bun ? input.replace(/,(?=\s*[}\]])/gu, '') : input);
const expected = new Set();
for (const [path, entry] of Object.entries(packages)) {
    if (bun) {
        const [id] = entry;
        if (/@workspace:/u.test(id)) continue;
        expected.add(id);
    } else if (path.includes('node_modules/') && !entry.link) {
        expected.add((entry.name ?? path.split('node_modules/').at(-1)) + '@' + entry.version);
    }
}
const { Results } = JSON.parse(readFileSync(report, 'utf8'));
const found = new Set(Results.filter(row => row.Target === file)
    .flatMap(row => row.Packages ?? []).map(pkg => pkg.Name + '@' + pkg.Version));
const missing = [...expected].filter(id => !found.has(id));
if (!expected.size || missing.length) throw new Error('Incomplete dependency inventory for ' + file + ': ' + missing.length + ' missing');
console.log(file + ': verified ' + expected.size + ' resolved packages');
