import "server-only";

import { enforceRateLimit } from "@/lib/rate-limit";
import { MAX_PROVIDER_REQUESTS_PER_DAY, MAX_PROVIDER_REQUESTS_PER_MINUTE } from "@/lib/limits";

/** Shared across all visitors and provider operations, including failed attempts. */
export async function consumeProviderBudget() {
  await enforceRateLimit("providers:minute", MAX_PROVIDER_REQUESTS_PER_MINUTE, 60);
  await enforceRateLimit("providers:day", MAX_PROVIDER_REQUESTS_PER_DAY, 86_400);
}
