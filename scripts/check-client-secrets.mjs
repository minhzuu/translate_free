import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const nextRequire = createRequire(require.resolve("next/package.json"));
nextRequire("@next/env").loadEnvConfig(process.cwd(), false, { info() {}, error() {} });

const privateKeys = [
  "CLOUDINARY_API_SECRET", "CLOUDFLARE_API_TOKEN", "ASSET_TOKEN_SECRET", "UPSTASH_REDIS_REST_TOKEN",
];
const root = path.resolve(".next/static");
if (!fs.existsSync(root)) throw new Error("Build first: npm run build.");
let files = 0;
const leakedKeys = new Set();
function scan(directory) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const filename = path.join(directory, entry.name);
    if (entry.isDirectory()) scan(filename);
    else if (/\.(?:js|map)$/.test(entry.name)) {
      files++;
      const text = fs.readFileSync(filename, "utf8");
      for (const key of privateKeys) {
        const value = process.env[key]?.trim();
        if (text.includes(key) || (value && value.length >= 12 && [value, JSON.stringify(value).slice(1, -1)].some(candidate => text.includes(candidate)))) leakedKeys.add(key);
      }
    }
  }
}
scan(root);
if (files === 0) throw new Error("No client JavaScript found; verify the build output.");
if (leakedKeys.size) {
  // Print names only. Never include matched values, source snippets or backups.
  console.error(`Client secret scan failed for: ${[...leakedKeys].join(", ")}`);
  process.exitCode = 1;
} else console.log(`Client secret scan passed (${files} JavaScript/source-map files).`);
