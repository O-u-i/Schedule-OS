import { lstat, readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { join } from "node:path";

// The source and README aliases stay in Git but are not desktop assets.
const logos = ["logo-54.svg", "logo-108.svg"];
export const approvedSvgHash = "c78a2db5f89e9bd9e55c44f28d87aed251cc8769478ef12a74544381f565741b";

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
        const source = await readFile(file);
        if (createHash("sha256").update(source).digest("hex") !== approvedSvgHash) {
          this.error(`${fileName} does not match the approved artwork.`);
        }
        this.emitFile({ type: "asset", fileName, source });
      }
    }
  };
}
