/*
 * Packages with publicly known faults, from `npm audit`. Needs the lockfiles only.
 *
 * Fails:  a fault of high or critical weight in a production package, unless
 *         exceptions.json accepts it until a date; an exception that has ended or is
 *         incomplete; and an audit that did not answer, which is never "no faults".
 * Shows:  everything else, and for a pull request what is new compared with its target.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const HEAVY = ["high", "critical"];

/* One line for each fault. npm also lists the packages that only depend on a faulty one. */
export function faultsOf(answer) {
  if (!answer || typeof answer.vulnerabilities !== "object" || !answer.metadata?.vulnerabilities)
    throw new Error(answer?.error?.summary || answer?.message || "no readable answer");
  const faults = new Map();
  for (const { via } of Object.values(answer.vulnerabilities))
    for (const one of via)
      if (typeof one === "object")
        faults.set(one.url, {
          id: one.url.split("/").pop(),
          package: one.name,
          severity: one.severity,
        });
  const counted = Object.values(answer.vulnerabilities).length;
  if (counted > 0 && faults.size === 0) throw new Error("faults without a description");
  return [...faults.values()];
}

/* The accepted ones for one application. Throws if the list itself is wrong. */
export function acceptedFor(application, exceptions, today) {
  return exceptions
    .filter((one) => {
      for (const field of ["application", "id", "package", "reason", "until"])
        if (typeof one[field] !== "string" || one[field].trim() === "")
          throw new Error(`exceptions.json: ${one.id ?? "one"} has no "${field}"`);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(one.until))
        throw new Error(`exceptions.json: ${one.id}: date`);
      return one.application === application && one.until >= today;
    })
    .map(({ id }) => id);
}

/* `before`: the ids in the target of the pull request, or undefined if there is none. */
export function judge({ production, all, before, accepted }) {
  const inProduction = new Set(production.map(({ id }) => id));
  return all.map((fault) => {
    const use = inProduction.has(fault.id) ? "production" : "development";
    return {
      ...fault,
      use,
      known: before === undefined ? "-" : before.has(fault.id) ? "known" : "NEW",
      fails: use === "production" && HEAVY.includes(fault.severity) && !accepted.includes(fault.id),
    };
  });
}

function ask(folder, more) {
  let problem;
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const patience = ["--fetch-timeout=20000", "--fetch-retries=0"];
    const args = ["audit", "--json", "--package-lock-only", ...patience, ...more];
    const { stdout } = spawnSync("npm", args, { cwd: folder, encoding: "utf8", timeout: 60_000 });
    try {
      return faultsOf(JSON.parse(stdout));
    } catch (error) {
      problem = error;
    }
  }
  throw new Error(`The audit did not answer: ${problem.message}`);
}

function askTarget(application) {
  const folder = mkdtempSync(join(tmpdir(), "audit-"));
  for (const file of ["package.json", "package-lock.json"])
    writeFileSync(
      join(folder, file),
      execFileSync("git", ["show", `HEAD^1:${application}/${file}`], { maxBuffer: 2 ** 27 }),
    );
  return new Set(ask(folder, []).map(({ id }) => id));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { exceptions } = JSON.parse(readFileSync(new URL("exceptions.json", import.meta.url)));
  const today = new Date().toISOString().slice(0, 10);
  const lines = [
    "| Application | Package | Fault | Weight | Used in | Before |",
    "|---|---|---|---|---|---|",
  ];
  let failed = false;
  const fail = (text) => {
    failed = true;
    console.log(`::error::${text}`);
  };
  for (const application of process.argv.slice(2)) {
    try {
      const faults = judge({
        production: ask(application, ["--omit=dev"]),
        all: ask(application, []),
        before: process.env.EVENT === "pull_request" ? askTarget(application) : undefined,
        accepted: acceptedFor(application, exceptions, today),
      });
      console.log(`${application}: ${faults.length} faults`);
      for (const { id, package: name, severity, use, known, fails } of faults) {
        lines.push(`| ${application} | ${name} | ${id} | ${severity} | ${use} | ${known} |`);
        if (fails) fail(`${application}: ${severity} fault ${id} in ${name}, used in production`);
        else if (known === "NEW")
          console.log(`::warning::${application}: new ${severity} fault ${id} in ${name} (${use})`);
      }
    } catch (error) {
      fail(`${application}: ${error.message}`);
    }
  }
  console.log(lines.join("\n"));
  if (process.env.GITHUB_STEP_SUMMARY)
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, lines.join("\n") + "\n");
  if (failed) process.exit(1);
}
