// PIN verifier for offline cashier switching. Uses PBKDF2-SHA256 through Web Crypto, so the
// same code runs on the server (Node) and in the till's browser.
//
// Trade-off: a till that holds verifiers can try PIN guesses offline. The cost factor below slows
// each guess to a fraction of a second, but a 4-digit PIN is still weak. Offline switching is
// therefore opt-in per business, and admins should prefer 6-digit PINs when it is enabled.

const ITERATIONS = 310_000;
const PREFIX = "pbkdf2-sha256";
const encoder = new TextEncoder();

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

async function derive(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array> {
  const key = await crypto.subtle.importKey("raw", encoder.encode(pin) as BufferSource, "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

export async function makePinVerifier(pin: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const hash = await derive(pin, salt, ITERATIONS);
  return `${PREFIX}$${ITERATIONS}$${toBase64(salt)}$${toBase64(hash)}`;
}

export async function checkPinVerifier(pin: string, verifier: string): Promise<boolean> {
  const [algo, iterations, saltB64, hashB64] = verifier.split("$");
  if (algo !== PREFIX || !iterations || !saltB64 || !hashB64) return false;
  const expected = fromBase64(hashB64);
  const actual = await derive(pin, fromBase64(saltB64), Number(iterations));
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}
