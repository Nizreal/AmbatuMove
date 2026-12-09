// Rasterize the approved Figma vector for Expo and browser launch surfaces.
const { chromium } = require("playwright");
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "..");
async function generate() {
  const svg = fs.readFileSync(
    path.join(root, "assets/figma/teal-logo.svg"),
    "utf8",
  );
  const browser = await chromium.launch(
    process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {},
  );
  try {
    const page = await browser.newPage();
    for (const [name, w, h, mark, bg] of [
      ["assets/figma/login-mark-v2.png", 228, 195, 228, "transparent"],
      ["assets/brand-v2.png", 1024, 1024, 620, "transparent"],
      ["public/favicon-teal-v2.png", 96, 96, 88, "#F5F7F3"],
    ]) {
      await page.setViewportSize({ width: w, height: h });
      await page.setContent(
        "<style>body{margin:0;display:grid;place-items:center;height:100vh;background:" +
          bg +
          "}svg{width:" +
          mark +
          "px;height:auto}</style>" +
          svg,
      );
      fs.mkdirSync(path.dirname(path.join(root, name)), { recursive: true });
      await page.screenshot({
        path: path.join(root, name),
        omitBackground: true,
      });
    }
  } finally {
    await browser.close();
  }
}
generate().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
