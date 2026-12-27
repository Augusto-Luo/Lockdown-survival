// Encode the title loop separately from the full resolution screening copy.
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
const folder = "verification/film/";
function encode(...args) {
  execFileSync(
    process.env.FFMPEG || "ffmpeg",
    ["-loglevel", "error", "-y", ...args],
    {
      cwd: fileURLToPath(new URL("../../", import.meta.url)),
      stdio: "inherit",
    },
  );
}
const loop = "public/ui/seventh-echo";
const video = [
  "-pix_fmt",
  "yuv420p",
  "-c:v",
  "libx264",
  "-preset",
  "fast",
  "-movflags",
  "+faststart",
];
encode(
  "-i",
  folder + "cover.jpg",
  "-vf",
  "scale=1440:810:flags=lanczos",
  "-frames:v",
  "1",
  "-q:v",
  "3",
  loop + ".jpg",
);
await import("./score.mjs");
const inputs = ["-i", folder + "master.mp4", "-i", folder + "score.wav"];
const audio = ["-c:a", "aac", "-b:a", "192k", "-t", "24"];
encode(
  ...inputs,
  ...audio,
  "-vf",
  "scale=1440:810:flags=lanczos",
  ...video,
  "-crf",
  "21",
  "-maxrate",
  "3500k",
  "-bufsize",
  "5500k",
  "-g",
  "60",
  loop + ".mp4",
);
if (!process.argv.includes("--web-only")) {
  encode(
    ...inputs,
    ...video,
    "-crf",
    "18",
    ...audio,
    folder + "Seventh-Echo.mp4",
  );
}
