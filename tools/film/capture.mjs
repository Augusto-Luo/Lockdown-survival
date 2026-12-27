// Run at the repository root against the Vite development server. This is an
// offline authoring tool, never part of the game or its runtime dependencies.
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
const { chromium } = await import(process.env.PLAYWRIGHT || "playwright-core");
const root = new URL("../../", import.meta.url);
const out = fileURLToPath(new URL("verification/film/", root));
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({
  channel: "chrome",
  args: ["--disable-background-networking", "--enable-unsafe-swiftshader"],
});
const ff = process.env.FFMPEG || "ffmpeg";
const fps = 30;
try {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error));
  page.on("console", (m) => {
    if (m.type() === "error" && m.text().includes("THREE"))
      errors.push(m.text());
  });
  // Changes elsewhere in a development workspace must not reload this take.
  await page.routeWebSocket(/.*/, () => {});
  await page.goto(
    new URL(
      "/tools/film/?width=1920",
      process.argv[2] || "http://127.0.0.1:5173",
    ).href,
  );
  await page.waitForFunction(() => window.draw !== undefined);
  const encoder = spawn(
    ff,
    [
      "-v",
      "error",
      "-y",
      "-f",
      "image2pipe",
      "-vcodec",
      "mjpeg",
      "-framerate",
      String(fps),
      "-i",
      "pipe:0",
      "-an",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-crf",
      "15",
      "-pix_fmt",
      "yuv420p",
      "-movflags",
      "+faststart",
      out + "master.mp4",
    ],
    { stdio: ["pipe", "inherit", "inherit"] },
  );
  const done = once(encoder, "exit");
  try {
    for (let i = 0; i < 24 * fps; i++) {
      const jpg = await page.evaluate((time) => {
        window.draw(time);
        return document
          .querySelector("canvas")
          .toDataURL("image/jpeg", 0.976)
          .split(",")[1];
      }, i / fps);
      if (errors.length) throw new Error(errors.join("\n"));
      const frame = Buffer.from(jpg, "base64");
      if (!encoder.stdin.write(frame)) await once(encoder.stdin, "drain");
      if (i % 60 === 0) console.log("Frame", i);
      if (i === 25) writeFileSync(out + "cover.jpg", frame);
    }
  } finally {
    encoder.stdin.end();
  }
  if ((await done)[0]) throw new Error("Master encode failed");
} finally {
  await browser.close();
}
