import { createHostedOperator, metered, upstash } from "../../../../src/hosted-operator";
import { createLabsOperator } from "../../../../src/labs/operator";
import { createLabJson } from "../../../../src/labs/transport";
import { Sarvam } from "../../../../src/sarvam";

// Only built when SKILL_COMPILER_LIVE=1 (see next.config.ts); the static export has no server.
// A compile is up to eighteen provider calls in sequence; a killed request keeps its whole hold.
export const maxDuration = 300;

const env = process.env;
const key = env.SARVAM_API_KEY?.trim();
const storeUrl = env.UPSTASH_REDIS_REST_URL ?? env.KV_REST_API_URL;
const storeToken = env.UPSTASH_REDIS_REST_TOKEN ?? env.KV_REST_API_TOKEN;
function credits(name: string, fallback: number): number {
  const value = Number(env[name] || fallback);
  if (!Number.isFinite(value) || value < 0) throw new Error(name + " must be a non-negative number of credits.");
  return value;
}

const handle = createHostedOperator({
  store: storeUrl && storeToken ? upstash(storeUrl, storeToken) : undefined,
  provider: key ? spend => new Sarvam(key, metered(spend)) : undefined,
  labs: key ? spend => createLabsOperator(createLabJson(key, metered(spend))) : undefined,
  caps: {
    total: credits("LIVE_CREDIT_CAP", 400),
    daily: credits("LIVE_DAILY_CREDIT_CAP", 100),
    visitor: credits("LIVE_VISITOR_CREDIT_CAP", 25),
  },
});

type Context = { params: Promise<{ op: string }> };
export async function GET(request: Request, { params }: Context): Promise<Response> {
  return handle(request, (await params).op);
}
export const POST = GET;
