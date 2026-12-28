#!/usr/bin/env node
/**
 * Check that every relative Markdown link, image and HTML src/href in the repository's docs
 * points at a file that actually exists. External http(s) links are not fetched.
 *
 *   node tools/check-docs.mjs
 *
 * Run by CI (the "Docs links" job). Exits 1 and lists the broken links if anything is missing.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const FILES = [
  'README.md',
  'CONTRIBUTING.md',
  'CODE_OF_CONDUCT.md',
  'SECURITY.md',
  'CHANGELOG.md',
  'LICENSE',
  'docs/PUBLISHING.md',
  'docs/BUILD_LOG.md',
  'making-of/README.md',
  'making-of/voice/script.md',
  'making-of/voices-samples/index.html',
  '.github/pull_request_template.md',
  '.github/ISSUE_TEMPLATE/bug_report.yml',
  '.github/ISSUE_TEMPLATE/feature_request.yml',
  '.github/ISSUE_TEMPLATE/config.yml',
];

// Files that are intentionally not in git (generated/binary media) — a doc may mention them as
// text, but a Markdown *link* to them would be broken for readers, so they are not exempt.
const problems = [];
let checked = 0;

const isSkippable = (target) =>
  !target ||
  target.startsWith('#') ||
  target.startsWith('/') ||
  /^(https?:|mailto:|tel:|data:)/i.test(target) ||
  target.includes('<') ||
  target.includes('${') ||
  target.includes('{{');

for (const rel of FILES) {
  const file = path.join(ROOT, rel);
  if (!fs.existsSync(file)) {
    problems.push(`${rel}: file listed in check-docs.mjs does not exist`);
    continue;
  }
  const text = fs.readFileSync(file, 'utf8');
  const targets = new Set();

  // Markdown inline links and images: [text](target "title") / ![alt](target)
  for (const m of text.matchAll(/!?\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) targets.add(m[1]);
  // Reference-style definitions: [id]: target
  for (const m of text.matchAll(/^\s*\[[^\]]+\]:\s*<?(\S+?)>?(?:\s+"[^"]*")?\s*$/gm)) targets.add(m[1]);
  // HTML src="..." / href="..."
  for (const m of text.matchAll(/\b(?:src|href)="([^"]+)"/g)) targets.add(m[1]);

  for (const raw of targets) {
    if (isSkippable(raw)) continue;
    const clean = decodeURIComponent(raw.split('#')[0].split('?')[0]);
    if (!clean) continue;
    checked += 1;
    const resolved = clean.startsWith('/') ? path.join(ROOT, clean) : path.resolve(path.dirname(file), clean);
    if (!fs.existsSync(resolved)) {
      problems.push(`${rel}: broken link → ${raw}`);
    }
  }
}

if (problems.length) {
  console.error(`check-docs: ${problems.length} broken link(s) out of ${checked} checked:\n`);
  for (const p of problems) console.error('  ' + p);
  process.exit(1);
}
console.log(`check-docs: OK — ${checked} relative links/images checked across ${FILES.length} files.`);
