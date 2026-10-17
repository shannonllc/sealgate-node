// Relays the browser SDK (sealgate-browser) to SealGate: one route for POST /api/passkey/options and /verify.
// The browser SDK posts { kind: 'register' | 'login', ... }; return the JSON (and the status) as is.
// In your app, import from 'sealgate-server'.
import { SealGate, SealGateError } from '../src/index';

const sg = new SealGate(); // reads SEALGATE_API_KEY

type User = { id: string; email: string };
declare function currentUser(req: Request): Promise<User | null>; // your login state
declare function createSession(externalId: string): Promise<void>; // your session

export async function POST(req: Request, step: 'options' | 'verify'): Promise<Response> {
  const body = (await req.json()) as {
    kind: 'register' | 'login';
    external_id?: string;
    challenge_id?: string;
    response?: Record<string, unknown>;
    name?: string;
  };
  try {
    if (body.kind === 'register') {
      const user = await currentUser(req);
      if (!user) return Response.json({ error: { code: 'unauthorized' } }, { status: 401 });
      if (step === 'options') {
        // Adding a second passkey needs signed_in: true. Decide it from your session, not from the browser
        return Response.json(
          await sg.register.options({
            external_id: user.id,
            display_name: user.email,
            signed_in: true,
          }),
        );
      }
      return Response.json(
        await sg.register.verify({
          challenge_id: String(body.challenge_id),
          response: body.response ?? {},
          name: body.name,
        }),
        { status: 201 },
      );
    }
    if (step === 'options')
      return Response.json(await sg.login.options({ external_id: body.external_id }));
    const r = await sg.login.verify({
      challenge_id: String(body.challenge_id),
      response: body.response ?? {},
    });
    await createSession(r.external_id);
    return Response.json(r);
  } catch (e) {
    if (e instanceof SealGateError && e.status) {
      return Response.json({ error: { code: e.code, message: e.message } }, { status: e.status });
    }
    throw e;
  }
}
