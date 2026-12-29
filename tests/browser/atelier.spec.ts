import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { readFile } from "node:fs/promises";
test("import, select, prioritize, diagnose and undo in the integrated atelier", async ({
  page,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Composez votre mosaïque" })).toBeVisible();
  const group = await readFile("tests/fixtures/synthetic-group.jpg");
  const second = await sharp({
    create: { width: 640, height: 480, channels: 3, background: "#bc7441" },
  })
    .png()
    .toBuffer();
  const third = await sharp({
    create: { width: 480, height: 640, channels: 3, background: "#244a71" },
  })
    .png()
    .toBuffer();
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles([
      { name: "Groupe.jpg", mimeType: "image/jpeg", buffer: group },
      { name: "Paysage.png", mimeType: "image/png", buffer: second },
      { name: "Portrait.png", mimeType: "image/png", buffer: third },
    ]);
  await expect(page.getByText("3 / 3 incluses")).toBeVisible();
  await expect(page.locator(".canvas-wrap canvas")).toBeVisible();
  await expect(page.locator(".status")).toContainText("3 ajoutée(s)");
  await page.getByRole("button", { name: "Dominante Groupe.jpg" }).click();
  await expect(page.getByRole("button", { name: "Dominante Groupe.jpg" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Disposition pondérée" }).click();
  await expect(page.getByRole("button", { name: "Pondérée", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Inspecter les zones" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog")).toContainText("4 visage(s) détecté(s)");
  await page.getByRole("button", { name: "Fermer l’inspection" }).click();
  await page.getByRole("button", { name: "Tourner" }).click();
  await page.getByRole("checkbox", { name: "Verrouiller le cadrage" }).check();
  await expect(page.getByRole("button", { name: "Tourner" })).toBeDisabled();
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByRole("button", { name: "Tourner" })).toBeEnabled();
  await page.getByRole("checkbox", { name: "Inclure Portrait.png" }).uncheck();
  await expect(page.getByText("2 / 3 incluses")).toBeVisible();
  await page.getByRole("button", { name: "Annuler" }).click();
  await expect(page.getByText("3 / 3 incluses")).toBeVisible();
  await page.getByRole("button", { name: "Replier les photos" }).click();
  await expect(page.locator(".canvas-wrap")).toBeVisible();
  await page.getByRole("button", { name: "Afficher les photos" }).click();
  await page.getByRole("button", { name: "Exporter", exact: true }).click();
  const exporter = page.getByRole("dialog", { name: "Exporter la mosaïque" });
  await exporter.getByRole("combobox", { name: "Profil", exact: true }).selectOption("screen");
  await exporter.getByLabel("PNG").check();
  await expect(exporter.getByText("Points à vérifier")).toBeVisible();
  await expect(exporter.getByRole("button", { name: "Générer les fichiers" })).toBeDisabled();
  await exporter.getByLabel("Autoriser les avertissements").check();
  await exporter.getByRole("button", { name: "Générer les fichiers" }).click();
  await expect(exporter.getByRole("status")).toContainText("2/2 fichier(s) prêt(s)", {
    timeout: 30000,
  });
  expect(await exporter.getByRole("link", { name: "Télécharger" }).count()).toBe(2);
  const download = page.waitForEvent("download");
  await exporter.getByRole("link", { name: "Télécharger" }).last().click();
  expect((await download).suggestedFilename()).toBe("mosaic-screen.png");
  await exporter.getByRole("button", { name: "Fermer" }).click();
  await page.getByText("Disposition libre", { exact: true }).click();
  await page.getByRole("button", { name: "Personnaliser les cadres" }).click();
  await expect(
    page.getByRole("button", { name: "Revenir à la disposition automatique" }),
  ).toBeVisible();
  await expect(page.locator(".fit-caption")).toContainText("Déplacer les cadres");
  await page.screenshot({ path: ".impeccable/review/free-active.png" });
  await page.getByLabel("Échanger avec").selectOption({ label: "Portrait.png" });
  await page.getByRole("button", { name: "Revenir à la disposition automatique" }).click();
  await page.getByRole("button", { name: "Proposer un format automatique" }).click();
  await expect(page.locator(".scene-summary")).toContainText("Personnalisé");
  await page.getByText("Cadres, texte et transparence", { exact: true }).click();
  await page.getByLabel("Texte sous les photos").fill("Souvenirs");
  await page.getByLabel("Fond transparent").check();
  await page.getByRole("button", { name: "Classer par qualité" }).click();
  await expect(page.getByRole("button", { name: "Ordre conseillé" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.screenshot({ path: ".impeccable/review/free-desktop.png" });
  await page.getByText("Projet", { exact: true }).click();
  const projectDownload = page.waitForEvent("download");
  await page.getByRole("button", { name: "Sauvegarder le projet" }).click();
  const project = await projectDownload;
  expect(project.suggestedFilename()).toBe("mosaic.pmosaic");
  const projectBytes = await readFile((await project.path())!);
  await page.getByLabel("Texte sous les photos").fill("Autre texte");
  await page
    .locator('input[accept=".pmosaic,.zip"]')
    .setInputFiles({ name: "mosaic.pmosaic", mimeType: "application/zip", buffer: projectBytes });
  await expect(page.locator(".status")).toContainText("Projet ouvert");
  await expect(page.getByLabel("Texte sous les photos")).toHaveValue("Souvenirs");
  await page.getByText("Projet", { exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".canvas-wrap")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(391);
  await page.getByRole("button", { name: "Afficher les réglages" }).click();
  await expect(page.locator("#panel-right")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Composition" })).toBeVisible();
  await page.getByLabel("Importance").selectOption("4");
  await expect(page.locator(".priority-badge")).toHaveText("4");
  await page.getByRole("button", { name: "Replier les réglages" }).click();
  await expect(page.locator("#toggle-right")).toBeFocused();
  expect(errors).toEqual([]);
});

test("Google Photos without a configured OAuth client has an actionable local failure", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Google Photos", exact: true }).click();
  const panel = page.getByRole("region", { name: "Importer Google Photos" });
  await expect(panel.getByRole("status")).toContainText("Configurer un client OAuth Web Google");
  await page.screenshot({ path: ".impeccable/review/google-photos.png" });
  await panel.getByRole("button", { name: "Fermer" }).click();
  await expect(page.getByRole("button", { name: "Google Photos", exact: true })).toBeEnabled();
});
test("Google Drive missing picker configuration is explained", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Google Drive", exact: true }).click();
  const panel = page.getByRole("region", { name: "Importer Google Drive" });
  await expect(panel.getByRole("status")).toContainText("GOOGLE_PICKER_API_KEY");
  await page.screenshot({ path: ".impeccable/review/google-drive.png" });
  await panel.getByRole("button", { name: "Fermer" }).click();
  await expect(page.getByRole("button", { name: "Google Drive", exact: true })).toBeEnabled();
});
