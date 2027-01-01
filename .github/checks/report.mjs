/*
 * Reads what Vitest or Playwright wrote about a run. A test that is skipped, marked "todo"
 * or needed a second try is a failure here, and so is a report that is missing or empty.
 *
 * node report.mjs <report.json> [--projects a,b] [--may-skip "title of one test"]
 */
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";

const PASSED = { vitest: "passed", playwright: "expected" };

function testsOf(report) {
  if (Array.isArray(report.testResults))
    return {
      kind: "vitest",
      broken: report.success === true ? [] : ["The run itself did not succeed"],
      tests: report.testResults.flatMap(({ name, assertionResults }) =>
        assertionResults.map(({ title, status }) => ({ title, status, where: name })),
      ),
    };
  if (Array.isArray(report.suites)) {
    const tests = [];
    const walk = (suite) => {
      for (const spec of suite.specs ?? [])
        for (const { status, projectName } of spec.tests)
          tests.push({ title: spec.title, status, where: spec.file, project: projectName });
      for (const inner of suite.suites ?? []) walk(inner);
    };
    report.suites.forEach(walk);
    const broken = (report.errors ?? []).map(({ message }) => message ?? "Unknown error");
    return { kind: "playwright", broken, tests };
  }
  throw new Error("This is no report of Vitest or Playwright.");
}

export function problems(report, { projects = [], maySkip = [] } = {}) {
  const { kind, broken, tests } = testsOf(report);
  const found = [...broken];
  if (!tests.some(({ status }) => status === PASSED[kind])) found.push("No test has passed");
  for (const project of projects)
    if (!tests.some((test) => test.project === project && test.status === PASSED[kind]))
      found.push(`No test of "${project}" has passed`);
  for (const { title, status, where } of tests) {
    if (status === PASSED[kind]) continue;
    if (status === "skipped" && maySkip.includes(title)) continue;
    found.push(`${status}: ${title} (${where})`);
  }
  return { found, tests: tests.length };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      projects: { type: "string" },
      "may-skip": { type: "string", multiple: true },
    },
  });
  let result;
  try {
    result = problems(JSON.parse(readFileSync(positionals[0], "utf8")), {
      projects: values.projects?.split(","),
      maySkip: values["may-skip"],
    });
  } catch (error) {
    result = { found: [`There is no report that can be read: ${error.message}`], tests: 0 };
  }
  const oneLine = (text) =>
    text.replaceAll("%", "%25").replaceAll("\r", "").replaceAll("\n", "%0A");
  for (const problem of result.found) console.log(`::error::${oneLine(problem)}`);
  console.log(`${result.tests} tests in the report, ${result.found.length} problems.`);
  if (result.found.length > 0) process.exit(1);
}
