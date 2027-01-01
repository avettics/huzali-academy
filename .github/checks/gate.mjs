/*
 * The last word. Green only if every part passed. "Skipped" counts only for an application
 * that did not change, and "cancelled", a missing part and an answer that nobody expects
 * never count.
 */
import { pathToFileURL } from "node:url";

import { APPLICATIONS } from "./changed.mjs";

const ALWAYS = ["changes", "repository"];
const PARTS = [...ALWAYS, ...APPLICATIONS];

export function problems(results) {
  const found = [];
  for (const part of PARTS) if (!Object.hasOwn(results, part)) found.push(`${part}: missing`);
  for (const part of Object.keys(results))
    if (!PARTS.includes(part)) found.push(`${part}: the gate does not know this part`);
  for (const part of ALWAYS)
    if (results[part] && results[part].result !== "success")
      found.push(`${part}: ${results[part].result}`);
  for (const part of APPLICATIONS) {
    if (!results[part]) continue;
    const changed = results.changes?.outputs?.[part];
    const wanted = { true: "success", false: "skipped" }[changed];
    if (!wanted) found.push(`${part}: nobody knows whether it changed`);
    else if (results[part].result !== wanted)
      found.push(`${part}: ${results[part].result}, and it should be ${wanted}`);
  }
  return found;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const results = JSON.parse(process.env.RESULTS ?? "{}");
  for (const [part, { result }] of Object.entries(results)) console.log(`${part}: ${result}`);
  const found = problems(results);
  for (const problem of found) console.log(`::error::${problem}`);
  if (found.length > 0) process.exit(1);
  console.log("Every part that had to run has passed.");
}
