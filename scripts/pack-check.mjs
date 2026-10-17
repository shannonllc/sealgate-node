#!/usr/bin/env node
// Packs the build with npm pack, installs it into an empty project, and checks that it works from plain Node (ESM
// and CJS), from TypeScript (module node16, ESM and CJS) and from Deno (when installed). Runs at the end of `test`.
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const pkgDir = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'));
const work = mkdtempSync(join(tmpdir(), 'sealgate-server-pack-'));
const require = createRequire(join(pkgDir, 'package.json'));

function step(name) {
  console.log(`[pack-check] ${name}`);
}
function fail(msg) {
  console.error(`[pack-check] NG: ${msg}`);
  process.exitCode = 1;
  throw new Error(msg);
}
function run(cmd, args, opts = {}) {
  const r = spawnSync(cmd, args, { encoding: 'utf8', ...opts });
  if (r.status !== 0) fail(`${cmd} ${args.join(' ')}\n${r.stdout}\n${r.stderr}`);
  return r.stdout;
}

// Verifies a signed body, and calls the API once through a fake fetch. The same on every runtime.
const SMOKE = `
  const secret = 'whsec_MfKQ9r8GKYqrTwjUPD8ILPZIo2LaLaSw';
  const body = JSON.stringify({ type: 'login.succeeded', timestamp: new Date().toISOString(), data: { app_id: 'app_1', external_id: 'u1' } });
  const wh = new Webhook(secret);
  const ts = Math.floor(Date.now() / 1000);
  const headers = { 'webhook-id': 'msg_1', 'webhook-timestamp': String(ts), 'webhook-signature': await wh.sign('msg_1', ts, body) };
  const event = await verifyWebhook(body, headers, secret);
  if (event.data.external_id !== 'u1') throw new Error('verify returned ' + JSON.stringify(event));
  let bad = null;
  try { await verifyWebhook(body + ' ', headers, secret); } catch (e) { bad = e; }
  if (!(bad instanceof WebhookVerificationError) || !(bad instanceof SealGateError)) throw new Error('verify accepted a changed body');
  const seen = [];
  const sg = new SealGate('sk_test_x', {
    baseUrl: 'https://api.test',
    fetch: async (url, init) => {
      seen.push({ url, init });
      return new Response(JSON.stringify({ challenge_id: 'chl_1', options: { challenge: 'c' } }), { status: 200, headers: { 'content-type': 'application/json' } });
    },
  });
  const r = await sg.login.options({ external_id: 'u1' });
  if (r.challenge_id !== 'chl_1') throw new Error('options returned ' + JSON.stringify(r));
  const h = seen[0].init.headers;
  if (seen[0].url !== 'https://api.test/v1/login/options') throw new Error('url ' + seen[0].url);
  if (h['user-agent'] !== 'sealgate-node/' + VERSION) throw new Error('user-agent ' + h['user-agent']);
  if (h.authorization !== 'Bearer sk_test_x') throw new Error('authorization ' + h.authorization);
  const gone = new SealGate('sk_test_x', { fetch: async () => new Response('{"error":{"code":"challenge_expired","message":"x"}}', { status: 410 }) });
  let e410 = null;
  try { await gone.login.verify({ challenge_id: 'c', response: {} }); } catch (e) { e410 = e; }
  if (!(e410 instanceof ChallengeExpiredError) || e410.code !== 'challenge_expired') throw new Error('410 was ' + e410);
`;

const IMPORTS =
  'SealGate, Webhook, verifyWebhook, SealGateError, WebhookVerificationError, ChallengeExpiredError, VERSION';

try {
  step('npm pack');
  const out = execFileSync('npm', ['pack', '--json', '--pack-destination', work], {
    cwd: pkgDir,
    encoding: 'utf8',
  });
  const [info] = JSON.parse(out);
  const files = info.files.map((f) => f.path).sort();
  const expected = [
    'CHANGELOG.md',
    'LICENSE',
    'README.md',
    'dist/index.cjs',
    'dist/index.d.cts',
    'dist/index.d.ts',
    'dist/index.js',
    'package.json',
  ];
  if (JSON.stringify(files) !== JSON.stringify(expected))
    fail(`files in the tarball: ${files.join(', ')}`);
  const tgz = join(work, info.filename);

  step('the tarball has no dependencies and no workspace references');
  const packed = JSON.parse(
    execFileSync('tar', ['-xzOf', tgz, 'package/package.json'], { encoding: 'utf8' }),
  );
  if (packed.name !== 'sealgate-server') fail(`name ${packed.name}`);
  for (const k of ['dependencies', 'peerDependencies', 'optionalDependencies']) {
    if (packed[k] && Object.keys(packed[k]).length)
      fail(`${k} in package.json: ${JSON.stringify(packed[k])}`);
  }
  for (const f of files.filter((x) => x.startsWith('dist/'))) {
    const src = execFileSync('tar', ['-xzOf', tgz, `package/${f}`], { encoding: 'utf8' });
    if (/workspace:/.test(src)) fail(`${f} refers to a workspace package`);
    if (/from ["']node:|require\(["']node:/.test(src))
      fail(`${f} imports a Node built-in statically`);
  }

  step('install into an empty project');
  const app = join(work, 'app');
  mkdirSync(app);
  writeFileSync(
    join(app, 'package.json'),
    JSON.stringify({ name: 'app', private: true, version: '0.0.0' }),
  );
  run(
    'npm',
    [
      'install',
      tgz,
      '--offline',
      '--no-audit',
      '--no-fund',
      '--ignore-scripts',
      '--no-package-lock',
    ],
    { cwd: app },
  );

  step('Node ESM (import)');
  writeFileSync(
    join(app, 'esm.mjs'),
    `import { ${IMPORTS} } from 'sealgate-server';\n${SMOKE}\nconsole.log('esm ok ' + VERSION);\n`,
  );
  if (!run(process.execPath, ['esm.mjs'], { cwd: app }).includes(`esm ok ${pkg.version}`))
    fail('esm');

  step('Node CJS (require)');
  writeFileSync(
    join(app, 'cjs.cjs'),
    `const { ${IMPORTS} } = require('sealgate-server');\n(async () => {${SMOKE}\nconsole.log('cjs ok ' + VERSION);\n})().catch((e) => { console.error(e); process.exit(1); });\n`,
  );
  if (!run(process.execPath, ['cjs.cjs'], { cwd: app }).includes(`cjs ok ${pkg.version}`))
    fail('cjs');

  // Extra runtimes (for example PACK_CHECK_RUNTIMES=/path/to/node18,/path/to/bun) run ESM and CJS too
  for (const bin of (process.env.PACK_CHECK_RUNTIMES ?? '').split(',').filter(Boolean)) {
    const v = run(bin, ['--version']).trim();
    step(`${bin} ${v}: ESM and CJS`);
    if (!run(bin, ['esm.mjs'], { cwd: app }).includes('esm ok')) fail(`esm on ${v}`);
    if (!run(bin, ['cjs.cjs'], { cwd: app }).includes('cjs ok')) fail(`cjs on ${v}`);
  }

  step('types under module node16 (ESM and CJS)');
  const typesNode = dirname(require.resolve('@types/node/package.json'));
  const TYPES = `
    const sg: SealGate = new SealGate('sk_test_x', { maxRetries: 1, timeout: 1000 });
    async function f(): Promise<void> {
      const o: RegisterOptions = await sg.register.options({ external_id: 'u1', display_name: 'taro', signed_in: true });
      const done = await sg.register.verify({ challenge_id: o.challenge_id, response: {}, name: 'iPhone' });
      const l: LoginResult = await sg.login.verify({ challenge_id: 'c', response: {} });
      const list: CredentialList = await sg.users.listCredentials(l.external_id);
      const audit = await sg.apps.audit('app_1', { event: 'login.failed', since: new Date(), limit: 10 });
      const ev: SealGateEvent = await verifyWebhook(Buffer.from(''), {}, 'whsec_x');
      if (ev.type === 'user.revoked') ev.data.revoked.toFixed();
      void [done.credential_id, list.data[0]?.backed_up, audit.data[0]?.at, o.options.challenge];
      try { await sg.apps.get('app_1'); } catch (e) { if (e instanceof RateLimitError) void e.retryAfter; }
    }
    void f;
  `;
  const imports =
    'SealGate, verifyWebhook, RateLimitError, type RegisterOptions, type LoginResult, type CredentialList, type SealGateEvent';
  const header = `import { ${imports} } from 'sealgate-server';\n`;
  writeFileSync(join(app, 'types.mts'), `${header}${TYPES}`);
  writeFileSync(join(app, 'types.cts'), `${header}${TYPES}`);
  writeFileSync(
    join(app, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        module: 'node16',
        moduleResolution: 'node16',
        target: 'ES2022',
        lib: ['ES2022', 'DOM'],
        strict: true,
        noEmit: true,
        typeRoots: [dirname(typesNode)],
        types: ['node'],
      },
      files: ['types.mts', 'types.cts'],
    }),
  );
  run(process.execPath, [require.resolve('typescript/bin/tsc'), '-p', 'tsconfig.json'], {
    cwd: app,
  });

  const deno = spawnSync('deno', ['--version'], { encoding: 'utf8' });
  if (deno.status === 0) {
    step('Deno (no permissions besides reading the package)');
    writeFileSync(
      join(app, 'deno.mjs'),
      `import { ${IMPORTS} } from './node_modules/sealgate-server/dist/index.js';\n${SMOKE}\nlet missing = null; try { new SealGate(); } catch (e) { missing = e; }\nif (!(missing instanceof SealGateError)) throw new Error('missing key did not throw');\nconsole.log('deno ok ' + VERSION);\n`,
    );
    if (
      !run('deno', ['run', '--no-prompt', '--allow-read=.', 'deno.mjs'], { cwd: app }).includes(
        'deno ok',
      )
    )
      fail('deno');
  } else {
    step('Deno is not installed; skipped');
  }

  console.log('[pack-check] all ok');
} finally {
  rmSync(work, { recursive: true, force: true });
}
