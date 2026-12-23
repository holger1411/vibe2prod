import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  chunkRefs, classifyJwt, findPublicSecretNames, inlineSourceMap, isEnvFile, looksLikeExposedFile, resolveSourceMap, scanText, sourceMapUrl,
} from '../skills/vibe2prod/scripts/lib/secrets.mjs';

// Key-shaped strings are assembled at runtime so the repository never contains a literal one.
const fake = (...parts) => parts.join('');
const jwt = (payload) => [
  Buffer.from('{"alg":"HS256","typ":"JWT"}').toString('base64url'),
  Buffer.from(JSON.stringify(payload)).toString('base64url'),
  'c2lnbmF0dXJl',
].join('.');

test('AI-provider keys are secrets', () => {
  const text = [
    fake('sk-', 'proj-', 'a'.repeat(40)),
    fake('sk-', 'ant-', 'api03-', 'b'.repeat(90)),
    fake('sk-', 'or-', 'v1-', 'c'.repeat(64)),
    fake('gs', 'k_', 'D'.repeat(52)),
  ].join(' ');
  const names = scanText(text, 'bundle.js').secrets.map((s) => s.pattern);
  assert.deepEqual(names, ['openai', 'anthropic', 'openrouter', 'groq']);
});

test('reported matches carry no secret value', () => {
  const key = fake('sk-', 'proj-', 'z'.repeat(40));
  const { secrets } = scanText(`const k = "${key}";`, 'app.js');
  assert.equal(secrets.length, 1);
  assert.ok(!JSON.stringify(secrets).includes(key));
  assert.equal(secrets[0].offset, 11);
});

test('Supabase anon key is public by design, service_role is a secret', () => {
  assert.equal(classifyJwt(jwt({ iss: 'supabase', role: 'anon' })).verdict, 'public');
  assert.equal(classifyJwt(jwt({ iss: 'supabase', role: 'service_role' })).verdict, 'secret');
  const { secrets, informational } = scanText(jwt({ role: 'anon' }), 'index.html');
  assert.equal(secrets.length, 0);
  assert.equal(informational.length, 1);
});

test('other JWTs fail unless long-expired without credential claims', () => {
  assert.equal(classifyJwt(jwt({ sub: 'user-1', exp: 4102444800 })).verdict, 'secret');
  assert.equal(classifyJwt(jwt({ exp: 1000000000 })).verdict, 'review');
});

test('publishable keys are not reported, Google keys go to their own bucket', () => {
  const text = `${fake('pk_', 'live_', 'abc123')} ${fake('sb_', 'publishable_', 'x'.repeat(30))} ${fake('AI', 'za', 'S'.repeat(35))}`;
  const r = scanText(text, 'x');
  assert.equal(r.secrets.length, 0);
  assert.equal(r.googleKeys.length, 1);
});

test('exposed files must match their format, not just return 200', () => {
  assert.equal(looksLikeExposedFile('/.env', 'API_KEY=abc\n'), true);
  assert.equal(looksLikeExposedFile('/.env', '<!doctype html><html>'), false);
  assert.equal(looksLikeExposedFile('/.git/config', '[core]\n\tbare = false'), true);
  assert.equal(looksLikeExposedFile('/.git/HEAD', 'ref: refs/heads/main\n'), true);
  assert.equal(looksLikeExposedFile('/.git/HEAD', '<html>'), false);
});

test('secret-named variables with a client-exposing prefix are found', () => {
  const found = findPublicSecretNames('const a = import.meta.env.VITE_OPENAI_API_KEY; process.env.NEXT_PUBLIC_SITE_URL', 'src/a.ts');
  assert.deepEqual(found.map((f) => f.name), ['VITE_OPENAI_API_KEY']);
});

test('source map URLs resolve against the script URL', () => {
  assert.equal(sourceMapUrl('x()\n//# sourceMappingURL=app.js.map', 'https://s.test/assets/app.js'), 'https://s.test/assets/app.js.map');
  assert.equal(sourceMapUrl('x()\n//# sourceMappingURL=data:application/json;base64,e30=', 'https://s.test/a.js'), null);
});

test('source maps are only fetched from the script or page origin', () => {
  const page = 'https://site.test/';
  assert.equal(resolveSourceMap('app.js.map', 'https://cdn.test/app.js', page), 'https://cdn.test/app.js.map');
  assert.equal(resolveSourceMap('https://site.test/m.map', 'https://cdn.test/app.js', page), 'https://site.test/m.map');
  assert.equal(resolveSourceMap('http://169.254.169.254/latest/meta-data', 'https://cdn.test/app.js', page), null);
  assert.equal(resolveSourceMap('file:///etc/passwd', 'https://cdn.test/app.js', page), null);
  assert.equal(resolveSourceMap('http://[::1', 'https://cdn.test/app.js', page), null);
});

test('documentation stand-ins and longer identifiers are not secrets', () => {
  const text = [
    fake('sk_', 'live_', 'your_key_here'), fake('sk_', 'test_', 'xxxx'), 'const task_test_mode = 1; let disk_live_view = 2;',
    fake('AKIA', 'IOSFODNN7', 'EXAMPLE'), fake('xo', 'xb-', 'your-token'),
    'if (pem.indexOf("-----BEGIN PRIVATE KEY-----") !== 0) throw new TypeError()',
  ].join('\n');
  const r = scanText(text, 'docs.js');
  assert.deepEqual(r.secrets, []);
  assert.deepEqual(r.review.map((x) => x.pattern), ['aws-access-key']);
});

test('real key shapes are still caught', () => {
  const body = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7';
  const text = [
    fake('sk_', 'live_', '51HqLyjWDarjtT1zdp7dc'), fake('xo', 'xb-', '123456789012-123456789012-AbCdEfGhIjKl'),
    fake('AKIA', 'Z7Q2M4N8R6T1W3Y5'), `-----BEGIN PRIVATE KEY-----\n${body}`, `"-----BEGIN RSA PRIVATE KEY-----\\n${body}"`,
  ].join('\n');
  assert.deepEqual(scanText(text, 'app.js').secrets.map((x) => x.pattern).sort(), ['aws-access-key', 'private-key', 'private-key', 'slack', 'stripe-secret']);
});

test('an anon role from another issuer needs a look, undecodable tokens too', () => {
  assert.equal(classifyJwt(jwt({ iss: 'https://auth.other.test', role: 'anon' })).verdict, 'review');
  assert.equal(classifyJwt('eyJhbGciOi.eyJicm9rZW4.c2ln').verdict, 'review');
});

test('variables for keys that are public by design are not reported', () => {
  const names = (t) => findPublicSecretNames(t, 'x').map((f) => f.name);
  assert.deepEqual(names('NEXT_PUBLIC_FIREBASE_API_KEY VITE_GOOGLE_MAPS_API_KEY NEXT_PUBLIC_POSTHOG_API_KEY'), []);
  assert.deepEqual(names('NEXT_PUBLIC_FIREBASE_PRIVATE_KEY VITE_OPENAI_API_KEY'), ['NEXT_PUBLIC_FIREBASE_PRIVATE_KEY', 'VITE_OPENAI_API_KEY']);
});

test('example env files are not leaks', () => {
  assert.deepEqual(['.env', '.env.local', '.env.example', '.env.sample', '.environment'].map(isEnvFile), [true, true, false, false, false]);
});

test('source maps in block comments and data URLs are read', () => {
  assert.equal(sourceMapUrl('x()\n/*# sourceMappingURL=app.js.map */', 'https://s.test/app.js'), 'https://s.test/app.js.map');
  const map = Buffer.from(JSON.stringify({ sourcesContent: ['const a = 1;'] })).toString('base64');
  assert.equal(inlineSourceMap(`x()\n//# sourceMappingURL=data:application/json;charset=utf-8;base64,${map}`), 'const a = 1;');
});

test('lazy chunks are followed on the page origin only', () => {
  const refs = chunkRefs('import("./admin.js"); m=["assets/shop-1a.js","https://cdn.test/x.js"]', 'https://s.test/assets/index.js', 'https://s.test/');
  assert.ok(refs.includes('https://s.test/assets/admin.js'));
  assert.ok(refs.includes('https://s.test/assets/shop-1a.js'));
  assert.ok(refs.every((r) => r.startsWith('https://s.test/')));
  assert.deepEqual(chunkRefs('import("./a.js")', 'https://cdn.test/i.js', 'https://s.test/'), []);
});
