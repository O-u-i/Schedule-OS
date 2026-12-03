import { lstat, readFile } from "node:fs/promises";
import { join } from "node:path";

// Keep this list in sync with the public/ exceptions in .gitignore.
const logos = ["logo.svg", "logo-54.svg", "logo-108.svg", "logo-160.svg", "logo-320.svg"];

/** @returns {import("vite").Plugin} */
export function approvedPublicAssets() {
  let publicDir;
  return {
    name: "scheduleos-approved-public-assets",
    apply: "build",
    configResolved(config) {
      publicDir = config.publicDir;
    },
    async buildStart() {
      if (!(await lstat(publicDir)).isDirectory()) this.error("public/ must be a regular directory.");
      for (const fileName of logos) {
        const file = join(publicDir, fileName);
        if (!(await lstat(file)).isFile()) this.error(`${fileName} must be a regular file.`);
        this.emitFile({ type: "asset", fileName, source: await readFile(file) });
      }
    }
  };
}
