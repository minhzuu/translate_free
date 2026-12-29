import { createRequire } from "node:module";
import cloudinaryPackage from "cloudinary";

const require = createRequire(import.meta.url);
createRequire(require.resolve("next/package.json"))("@next/env").loadEnvConfig(process.cwd(), false, { info() {}, error() {} });
const required = ["CLOUDINARY_CLOUD_NAME", "CLOUDINARY_API_KEY", "CLOUDINARY_API_SECRET"];
const missing = required.filter(key => !process.env[key]?.trim());
if (missing.length) {
  console.error(`Missing environment variables: ${missing.join(", ")}`);
  process.exit(1);
}
const { v2: cloudinary } = cloudinaryPackage;
cloudinary.config({ cloud_name: process.env.CLOUDINARY_CLOUD_NAME.trim(), api_key: process.env.CLOUDINARY_API_KEY.trim(), api_secret: process.env.CLOUDINARY_API_SECRET.trim(), secure: true, timeout: 30000 });
const finite = value => typeof value === "number" && Number.isFinite(value) ? value : null;
try {
  const usage = await cloudinary.api.usage();
  const credits = { used: finite(usage.credits?.usage), limit: finite(usage.credits?.limit), percent: finite(usage.credits?.used_percent) };
  console.log(JSON.stringify({
    provider: "cloudinary", checkedAt: new Date().toISOString(), usageUpdatedAt: typeof usage.last_updated === "string" ? usage.last_updated : null,
    credits, transformations: finite(usage.transformations?.usage), storageBytes: finite(usage.storage?.usage), bandwidthBytes: finite(usage.bandwidth?.usage),
    nearLimit: credits.percent === null ? null : credits.percent >= 90,
  }));
  console.log(JSON.stringify({ provider: "cloudflare", dailyNeuronUsage: "unverified", reason: "Inference credentials do not report account-wide daily usage; check the Workers AI dashboard.", inferenceRequestsMade: 0 }));
} catch {
  console.error("Cloudinary usage check failed. Check local credentials and provider availability. No raw provider error is printed.");
  process.exitCode = 1;
}
