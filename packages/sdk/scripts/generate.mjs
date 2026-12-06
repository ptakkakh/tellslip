// Generates the typed client in src/generated from idl/tellslip.json, which
// programs/tellslip/test.sh copies from `anchor build`.
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { rootNodeFromAnchor } from '@codama/nodes-from-anchor';
import { renderVisitor } from '@codama/renderers-js';
import { createFromRoot } from 'codama';

const pkg = fileURLToPath(new URL('..', import.meta.url));
const idl = JSON.parse(readFileSync(new URL('../idl/tellslip.json', import.meta.url), 'utf8'));
const codama = createFromRoot(rootNodeFromAnchor(idl));
await codama.accept(renderVisitor(pkg, { syncPackageJson: false, kitImportStrategy: 'rootOnly' }));
