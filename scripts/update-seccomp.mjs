import { existsSync, readFileSync, writeFileSync } from 'node:fs';

async function main() {
  const args = process.argv.slice(2);
  if (args.length && (args.length !== 1 || args[0] !== '--check')) {
    throw new Error('Usage: npm run update:seccomp [-- --check]');
  }

  const lock = JSON.parse(readFileSync(new URL('../package-lock.json', import.meta.url), 'utf8'));
  const version = lock.packages?.['node_modules/playwright']?.version;
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error('Expected a stable Playwright version in package-lock.json');

  const tag = 'v' + version;
  const path = 'utils/docker/seccomp_profile.json';
  const source = 'https://raw.githubusercontent.com/microsoft/playwright/' + tag + '/' + path;
  const response = await fetch(source, { signal: AbortSignal.timeout(20000), redirect: 'error' });
  if (!response.ok) throw new Error('HTTP ' + response.status + ' fetching ' + source);
  const upstream = await response.text();
  const profile = JSON.parse(upstream);
  if (profile?.defaultAction !== 'SCMP_ACT_ERRNO' || !Array.isArray(profile.syscalls) || !profile.syscalls.length) {
    throw new Error('Unexpected seccomp profile. Review manually at ' + source);
  }

  const file = new URL('../seccomp_profile.json', import.meta.url);
  const local = existsSync(file) ? readFileSync(file, 'utf8') : '';
  if (local.replaceAll('\r\n', '\n') === upstream.replaceAll('\r\n', '\n')) {
    console.log('seccomp_profile.json already matches Playwright ' + tag + '.');
    return;
  }
  if (args.includes('--check')) throw new Error('Profile differs from Playwright ' + tag + '. Run npm run update:seccomp.');

  // Keep the original attribution until we actually replace the profile.
  const notices = new URL('../THIRD_PARTY_NOTICES.md', import.meta.url);
  const original = readFileSync(notices, 'utf8');
  const previous = original.match(/Microsoft Playwright (v\d+\.\d+\.\d+):/)?.[1];
  const link = 'https://github.com/microsoft/playwright/blob/';
  if (!previous || !original.includes(link + previous + '/' + path)) {
    throw new Error('Cannot locate Playwright attribution in THIRD_PARTY_NOTICES.md');
  }
  const updated = original
    .replace('Microsoft Playwright ' + previous + ':', 'Microsoft Playwright ' + tag + ':')
    .replace(link + previous + '/' + path, link + tag + '/' + path);
  if (updated !== original) writeFileSync(notices, updated);
  writeFileSync(file, upstream);
  console.log('Updated seccomp_profile.json from Playwright ' + tag + '. Review the diff before committing.');
}

main().catch((error) => {
  console.error(error.message, error.cause?.message ?? '');
  process.exitCode = 1;
});
