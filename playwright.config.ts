import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  workers: 1,
  timeout: 45_000,
  use: {
    baseURL: "http://127.0.0.1:18766",
    viewport: { width: 1366, height: 768 },
    launchOptions: process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
  },
  webServer: {
    command: "npm start",
    url: "http://127.0.0.1:18766/health",
    env: {
      PHOTO_MOSAIC_PORT: "18766",
      PHOTO_MOSAIC_OAUTH_CONFIG: "tests/fixtures/nonexistent-oauth.json",
      GOOGLE_PICKER_API_KEY: "",
      GOOGLE_CLOUD_PROJECT_NUMBER: "",
    },
    reuseExistingServer: false,
    timeout: 30_000,
  },
});
