import fs from "node:fs";
import { randomBytes } from "node:crypto";

const file = ".env.local";
if (!fs.existsSync(file)) fs.copyFileSync(".env.example", file);
const content = fs.readFileSync(file, "utf8");
const existing = content.match(/^ASSET_TOKEN_SECRET\s*=\s*(.*)$/m)?.[1]?.trim().replace(/^(['"])(.*)\1$/, "$2");
if (existing) {
  if (Buffer.byteLength(existing, "utf8") < 32) {
    console.error("ASSET_TOKEN_SECRET hiện tại quá ngắn. Hãy cấu hình ít nhất 32 byte; key hiện tại được giữ nguyên.");
    process.exitCode = 1;
  } else console.log("Giữ nguyên .env.local và key quản lý audio hiện có.");
} else {
  const value = randomBytes(48).toString("base64url");
  const next = /^ASSET_TOKEN_SECRET\s*=.*$/m.test(content)
    ? content.replace(/^ASSET_TOKEN_SECRET\s*=.*$/m, `ASSET_TOKEN_SECRET=${value}`)
    : `${content.trimEnd()}\n\nASSET_TOKEN_SECRET=${value}\n`;
  fs.writeFileSync(file, next);
  console.log("Đã tạo key quản lý audio trong .env.local. Key không được in ra màn hình.");
}
