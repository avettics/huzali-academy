/*
 * Which applications a pull request touches. Academy and Admin are built from the API's
 * description, so a change in api/ checks them too. What nobody knows checks everything.
 */
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const APPLICATIONS = ["academy", "api", "admin"];
const AFFECTS = { academy: ["academy"], admin: ["admin"], api: APPLICATIONS };
/* Read by people only. */
const TEXT = new Set(["README.md"]);

export function affected(files) {
  const found = new Set();
  for (const file of files) {
    if (TEXT.has(file)) continue;
    const folder = file.includes("/") ? file.slice(0, file.indexOf("/")) : "";
    const applications = Object.hasOwn(AFFECTS, folder) ? AFFECTS[folder] : APPLICATIONS;
    for (const one of applications) found.add(one);
  }
  return Object.fromEntries(APPLICATIONS.map((one) => [one, found.has(one)]));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const all = Object.fromEntries(APPLICATIONS.map((one) => [one, true]));
  let result = all;
  if (process.env.EVENT === "pull_request") {
    // HEAD is the merge with the target, and HEAD^1 the target. A moved file counts twice.
    const changed = execFileSync(
      "git",
      ["diff", "--name-only", "--no-renames", "-z", "HEAD^1", "HEAD"],
      { encoding: "utf8" },
    );
    result = affected(changed.split("\0").filter(Boolean));
  }
  const lines = Object.entries(result).map(([name, value]) => `${name}=${value}`);
  console.log(lines.join("\n"));
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines.join("\n") + "\n");
}
