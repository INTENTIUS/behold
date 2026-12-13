// Fails a release build while a docs page still holds a placeholder the release
// fills, such as the "RELEASE (DATE)" cell of the cold-start comparison. It
// checks only when CHANT_RELEASE_TRAIN is set (the release job sets it), so
// docs builds on main pass with the placeholder in place.

import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const PLACEHOLDERS = ['RELEASE (DATE)'];
const content = fileURLToPath(new URL('../src/content/docs', import.meta.url));

/** Each page under the docs content folder with a placeholder still in it: file, line and the placeholder. */
export function placeholdersIn(dir) {
	const out = [];
	for (const name of readdirSync(dir)) {
		const p = join(dir, name);
		if (statSync(p).isDirectory()) out.push(...placeholdersIn(p));
		else if (/\.mdx?$/.test(name))
			readFileSync(p, 'utf8')
				.split('\n')
				.forEach((line, i) => {
					for (const ph of PLACEHOLDERS) if (line.includes(ph)) out.push({ file: relative(content, p), line: i + 1, placeholder: ph });
				});
	}
	return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
	const found = placeholdersIn(content);
	const release = !!process.env.CHANT_RELEASE_TRAIN || process.argv.includes('--release');
	for (const f of found) console.error(`${release ? 'error' : 'note'}: ${f.file}:${f.line} still holds "${f.placeholder}". The release fills it in.`);
	if (release && found.length) process.exit(1);
}
