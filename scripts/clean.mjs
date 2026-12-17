// Lists Remotion temp dirs (webpack bundles, chrome profiles) in $REMOTION_TMP / ~/remotion-tmp
// and in the system temp dir, and asks before deleting. Never deletes anything outside the
// project/temp area (plan risk rule).
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import readline from "node:readline";
import { execFileSync } from "node:child_process";

const tmp = process.env.REMOTION_TMP ?? path.join(os.homedir(), "remotion-tmp");
const systemTmp = os.tmpdir();
const patterns = ["remotion-webpack-bundle-", "puppeteer_dev_chrome_profile-", "remotion-shared-memory-", "glinfo-profile-"];

const du = (p) => {
  try {
    return execFileSync("du", ["-sh", p]).toString().split("\t")[0].trim();
  } catch {
    return "?";
  }
};

const found = [];
const scan = (dir) => {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir)) {
    if (patterns.some((p) => e.startsWith(p))) {
      const p = path.join(dir, e);
      found.push({ path: p, size: du(p) });
    }
  }
};
scan(tmp);
if (path.resolve(systemTmp) !== path.resolve(tmp)) scan(systemTmp);

if (found.length === 0) {
  console.log(`no Remotion temp dirs in ${tmp}`);
  process.exit(0);
}
for (const f of found) console.log(`${f.size}\t${f.path}`);
if (!process.stdin.isTTY) {
  console.log("non-interactive: nothing deleted (run in a terminal to confirm deletion)");
  process.exit(0);
}
const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
rl.question(`delete these ${found.length} dirs? [y/N] `, (ans) => {
  rl.close();
  if (ans.trim().toLowerCase() !== "y") return console.log("kept");
  for (const f of found) fs.rmSync(f.path, { recursive: true, force: true });
  console.log("deleted");
});
