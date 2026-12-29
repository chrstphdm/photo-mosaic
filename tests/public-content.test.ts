import { expect, test } from "vitest";
import { inspectPublicPath, inspectPublicText } from "../scripts/check-public-content.ts";
test("rejects accidentally tracked private media, project archives and credential files", () => {
  for (const path of [
    "family/holiday.JPG",
    "vite/.env.local",
    "client_secret_123.json",
    "oauth-client.json",
    "launcher.json",
    "secret/credentials.json",
    "project.pmosaic",
    "models/yunet.onnx",
    "private-data/info.txt",
    "tls.pem",
    "screenshots/demo.png",
  ])
    expect(inspectPublicPath(path)).not.toBeNull();
  for (const path of [
    "README.md",
    "packages/server/src/google.ts",
    ".env.example",
    "tests/fixtures/synthetic-group.jpg",
  ])
    expect(inspectPublicPath(path)).toBeNull();
  expect(inspectPublicPath("elsewhere/synthetic-group.jpg")).not.toBeNull();
});
test("finds common secret patterns without printing or preserving a value", () => {
  expect(inspectPublicText("key=" + ("AIza" + "Z".repeat(35)))).toEqual(["Google API key"]);
  expect(inspectPublicText("secret=" + ("GOCSPX-" + "x".repeat(20)))).toEqual([
    "Google OAuth client secret",
  ]);
  expect(inspectPublicText("token=" + ("ghp_" + "x".repeat(36)))).toEqual(["GitHub token"]);
  expect(inspectPublicText("-----BEGIN " + "PRIVATE KEY-----")).toEqual(["private key"]);
  expect(inspectPublicText("synthetic-oauth-token\nGOOGLE_PICKER_API_KEY")).toEqual([]);
});
