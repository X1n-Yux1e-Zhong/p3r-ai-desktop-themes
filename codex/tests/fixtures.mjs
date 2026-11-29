import { existsSync } from "node:fs";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";

export function findEdge() {
  if (process.env.P3R_TEST_EDGE) return process.env.P3R_TEST_EDGE;
  const roots = [process.env["ProgramFiles(x86)"], process.env.ProgramFiles, process.env.LOCALAPPDATA];
  for (const root of roots.filter(Boolean)) {
    const candidate = join(root, "Microsoft", "Edge", "Application", "msedge.exe");
    if (existsSync(candidate)) return candidate;
  }
  throw new Error("Microsoft Edge was not found. Set P3R_TEST_EDGE to its executable.");
}

export async function writeFixtureAssets(directory, count = 3) {
  const pixel = Buffer.from("UklGRiIAAABXRUJQVlA4IBYAAAAwAQCdASoBAAEADsD+JaQAA3AAAAAA", "base64");
  const filenames = ["shenti_1080p.webp", "lingdai.webp", "yanjing.webp"].slice(0, count);
  await mkdir(directory, { recursive: true });
  return Promise.all(filenames.map(async (filename, index) => {
    // Distinguish the otherwise identical single-pixel fixtures with a RIFF chunk the decoder ignores.
    const fixture = Buffer.concat([pixel, Buffer.from([74, 85, 78, 75, 2, 0, 0, 0, index, 0])]);
    fixture.writeUInt32LE(fixture.length - 8, 4);
    await writeFile(join(directory, filename), fixture);
    return fixture;
  }));
}
