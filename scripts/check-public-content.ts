import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

// The only deliberately redistributable binary in the V1 repository.
const approvedFixtures = new Map([
  [
    "tests/fixtures/synthetic-group.jpg",
    "63d572cae5e1375deeb30bce5a6035cc18c5b41a72cf267af48aba1833431747",
  ],
]);
const mediaExtension =
  /\.(?:avif|gif|heic|heif|jpe?g|png|tiff?|webp|bmp|ico|dng|raw|mp4|mov|webm|pdf|zip|pmosaic|onnx)$/i;
const localConfig =
  /(?:^|\/)(?:\.env(?:\..*)?|client[_-]secret[^/]*\.json|oauth[-_]client[^/]*\.json|credentials[^/]*\.json|launcher\.json|[^/]*\.(?:key|pem|p12|pfx))$/i;
const checks: { name: string; pattern: RegExp }[] = [
  { name: "Google API key", pattern: /AIza[0-9A-Za-z_-]{35}/ },
  { name: "Google OAuth client secret", pattern: /GOCSPX-[0-9A-Za-z_-]{15,}/ },
  { name: "Google OAuth access token", pattern: /ya29\.[0-9A-Za-z_-]{20,}/ },
  { name: "GitHub token", pattern: /gh[pousr]_[0-9A-Za-z]{30,}|github_pat_[0-9A-Za-z_]{40,}/ },
  { name: "private key", pattern: /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/ },
];

export function inspectPublicPath(path: string): string | null {
  const clean = path.replaceAll("\\", "/");
  if (approvedFixtures.has(clean)) return null;
  if (localConfig.test(clean) && !clean.endsWith("/.env.example") && clean !== ".env.example")
    return "local credentials or key file";
  if (mediaExtension.test(clean)) return "unapproved binary/media or project file";
  if (/^(?:private-data|private|data|models|exports|benchmark-results)\//i.test(clean))
    return "local data directory";
  return null;
}
export function inspectPublicText(value: string): string[] {
  return checks.filter(({ pattern }) => pattern.test(value)).map(({ name }) => name);
}

export function scanTrackedFiles(root: string) {
  const paths = execFileSync("git", ["ls-files", "-z"], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  })
    .split("\0")
    .filter(Boolean);
  const violations: { path: string; reason: string }[] = [];
  for (const path of paths) {
    const reason = inspectPublicPath(path);
    if (reason) {
      violations.push({ path, reason });
      continue;
    }
    const full = resolve(root, path);
    let st;
    try {
      st = lstatSync(full);
    } catch {
      violations.push({ path, reason: "missing tracked file" });
      continue;
    }
    if (!st.isFile() || st.isSymbolicLink()) {
      violations.push({ path, reason: "non-regular tracked file" });
      continue;
    }
    if (st.size > 2 * 1024 * 1024) {
      violations.push({ path, reason: "tracked file > 2 MiB; review before adding" });
      continue;
    }
    const approvedHash = approvedFixtures.get(path);
    if (approvedHash) {
      if (createHash("sha256").update(readFileSync(full)).digest("hex") !== approvedHash)
        violations.push({ path, reason: "approved fixture changed; review its SHA-256" });
      continue;
    }
    try {
      const decoded = new TextDecoder("utf-8", { fatal: true }).decode(readFileSync(full));
      if (decoded.includes("\0")) {
        violations.push({ path, reason: "unexpected binary content" });
        continue;
      }
      for (const reason of inspectPublicText(decoded)) violations.push({ path, reason });
    } catch {
      violations.push({ path, reason: "non-UTF-8 or unreadable tracked file" });
    }
  }
  return { files: paths.length, violations };
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const result = scanTrackedFiles(process.cwd());
  console.log(
    `Public content check: ${result.files} tracked files, ${result.violations.length} findings.`,
  );
  // Do not print secret content, only the path and class of finding.
  for (const { path, reason } of result.violations) console.error(`${path}: ${reason}`);
  if (result.violations.length) process.exitCode = 1;
}
