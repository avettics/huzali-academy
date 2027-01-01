/* node --test ".github/checks/*.test.mjs" */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";

import { acceptedFor, faultsOf, judge } from "./audit.mjs";
import { affected } from "./changed.mjs";
import { problems as gate } from "./gate.mjs";
import { problems as read } from "./report.mjs";

describe("what changed", () => {
  const cases = [
    [[], ""],
    [["README.md"], ""],
    [["academy/app/page.tsx"], "academy"],
    [["admin/README.md"], "admin"],
    [["api/openapi.json"], "academy api admin"],
    [["academy/a.ts", "admin/b.ts"], "academy admin"],
    [[".github/workflows/api.yml"], "academy api admin"],
    [["new-folder/file.ts"], "academy api admin"],
    [["package.json"], "academy api admin"],
    [["constructor/file.ts"], "academy api admin"],
  ];
  for (const [files, expected] of cases)
    it(files.join(" and ") || "nothing", () => {
      const found = Object.entries(affected(files)).filter(([, yes]) => yes);
      assert.equal(found.map(([name]) => name).join(" "), expected);
    });
});

describe("the last job", () => {
  const run = (changed, results = {}) => ({
    changes: { result: "success", outputs: changed },
    repository: { result: "success", outputs: {} },
    ...Object.fromEntries(
      ["academy", "api", "admin"].map((part) => [
        part,
        { result: changed[part] === "true" ? "success" : "skipped", outputs: {} },
      ]),
    ),
    ...Object.fromEntries(Object.entries(results).map(([part, result]) => [part, { result }])),
  });
  const everything = { academy: "true", api: "true", admin: "true" };
  const nothing = { academy: "false", api: "false", admin: "false" };

  it("is green if all passed, and if what did not change was left out", () => {
    assert.deepEqual(gate(run(everything)), []);
    assert.deepEqual(gate(run({ ...nothing, admin: "true" })), []);
    assert.deepEqual(gate(run(nothing)), []);
  });
  for (const part of ["changes", "repository", "academy", "api", "admin"])
    for (const result of ["failure", "cancelled", "skipped", "", undefined])
      it(`is red if ${part} says "${result}"`, () => {
        assert.notEqual(gate(run(everything, { [part]: result })).length, 0);
      });
  it("is red if a part is missing, unknown, or ran without need", () => {
    const { api: _, ...without } = run(everything);
    assert.notEqual(gate(without).length, 0);
    assert.notEqual(gate({ ...run(everything), other: { result: "success" } }).length, 0);
    assert.notEqual(gate(run(nothing, { api: "success" })).length, 0);
    assert.notEqual(gate({}).length, 0);
  });
  it("is red if nobody knows what changed", () => {
    for (const api of ["", undefined, "yes"])
      assert.notEqual(gate(run({ ...everything, api }, { api: "skipped" })).length, 0);
  });
});

describe("the report of a run", () => {
  const vitest = (...statuses) => ({
    success: !statuses.includes("failed"),
    testResults: [
      { name: "a.test.ts", assertionResults: statuses.map((status) => ({ title: "one", status })) },
    ],
  });
  const playwright = (...statuses) => ({
    errors: [],
    suites: [
      {
        specs: [],
        suites: [
          {
            specs: statuses.map((status) => ({
              ...{ title: "one", file: "a.spec.ts" },
              tests: [{ status, projectName: "chromium" }],
            })),
          },
        ],
      },
    ],
  });
  it("is fine if every test passed", () => {
    assert.deepEqual(read(vitest("passed", "passed")).found, []);
    assert.deepEqual(read(playwright("expected"), { projects: ["chromium"] }).found, []);
  });
  for (const status of ["failed", "skipped", "pending", "todo", "disabled"])
    it(`is not if Vitest says ${status}`, () =>
      assert.notEqual(read(vitest("passed", status)).found.length, 0));
  for (const status of ["unexpected", "skipped", "flaky"])
    it(`is not if Playwright says ${status}`, () =>
      assert.notEqual(read(playwright("expected", status)).found.length, 0));
  it("is not if nothing ran, or a browser is missing, or something went wrong around it", () => {
    assert.notEqual(read(vitest()).found.length, 0);
    assert.notEqual(read(playwright()).found.length, 0);
    assert.notEqual(read(playwright("expected"), { projects: ["webkit"] }).found.length, 0);
    assert.notEqual(read({ ...vitest("passed"), success: false }).found.length, 0);
    const error = { errors: [{ message: "The server did not start" }] };
    assert.notEqual(read({ ...playwright("expected"), ...error }).found.length, 0);
    assert.throws(() => read({}));
  });
  it("lets only the named test be skipped, and only skipped", () => {
    const may = { maySkip: ["one"] };
    assert.deepEqual(read(playwright("expected", "skipped"), may).found, []);
    assert.notEqual(read(playwright("expected", "unexpected"), may).found.length, 0);
    assert.notEqual(read(playwright("skipped"), may).found.length, 0);
    assert.notEqual(read(playwright("expected", "skipped"), { maySkip: ["two"] }).found.length, 0);
  });
});

describe("known faults", () => {
  const fault = (id, severity) => ({ id, severity, package: "example" });
  const answer = (...via) => ({
    metadata: { vulnerabilities: {} },
    vulnerabilities: via.length > 0 ? { example: { via } } : {},
  });
  it("come from an answer, and no answer is never an empty one", () => {
    assert.deepEqual(faultsOf(answer()), []);
    const one = { url: "https://github.com/advisories/GHSA-x", name: "example", severity: "high" };
    assert.deepEqual(faultsOf(answer(one)), [fault("GHSA-x", "high")]);
    for (const wrong of [
      ...[null, {}, { message: "request failed" }, { error: { summary: "ENOTFOUND" } }],
      ...[answer("other-package"), { vulnerabilities: {} }],
    ])
      assert.throws(() => faultsOf(wrong));
  });
  it("fail only if heavy, in production and not accepted", () => {
    const all = [
      fault("a", "high"),
      fault("b", "critical"),
      fault("c", "moderate"),
      fault("d", "high"),
    ];
    const production = [all[0], all[2], all[3]];
    const judged = judge({ production, all, before: new Set(["a"]), accepted: ["d"] });
    assert.deepEqual(
      judged.map(({ id, use, known, fails }) => [id, use, known, fails]),
      [
        ["a", "production", "known", true],
        ["b", "development", "NEW", false],
        ["c", "production", "NEW", false],
        ["d", "production", "NEW", false],
      ],
    );
  });
  it("are accepted for one application, with a reason and until a day", () => {
    const one = {
      application: "api",
      id: "a",
      package: "example",
      reason: "Why",
      until: "2027-02-01",
    };
    assert.deepEqual(acceptedFor("api", [one], "2027-02-01"), ["a"]);
    assert.deepEqual(acceptedFor("api", [one], "2027-02-02"), []);
    assert.deepEqual(acceptedFor("admin", [one], "2027-01-01"), []);
    for (const wrong of [{ reason: " " }, { until: "soon" }, { package: undefined }])
      assert.throws(() => acceptedFor("api", [{ ...one, ...wrong }], "2027-01-01"));
  });
});

/* What the tools do not look for. */
describe("the workflow files", () => {
  const folder = new URL("../workflows/", import.meta.url);
  const files = readdirSync(folder).map((name) => ({
    name,
    text: readFileSync(new URL(name, folder), "utf8").replace(/^\s*#.*$/gm, ""),
  }));
  const action = readFileSync(new URL("../actions/install/action.yml", import.meta.url), "utf8");

  it("use fixed actions, no secret, no right to write, and nothing that hides a failure", () => {
    for (const { name, text } of [...files, { name: "install", text: action }]) {
      for (const [, used] of text.matchAll(/uses:\s*(\S+)/g))
        assert.match(used, /^(\.\/\.github\/\S+|actions\/[a-z-]+@[0-9a-f]{40})$/, name);
      assert.doesNotMatch(
        text,
        /pull_request_target|workflow_run|secrets[.[]|secrets: inherit|continue-on-error|:\s*write|\|\|\s*true|paths(-ignore)?:/,
        name,
      );
    }
  });
  it("leave out no job or step on a condition, except an application that did not change", () => {
    for (const { name, text } of files) {
      const conditions = [...text.matchAll(/^( *)(?:- )?if: (.*)$/gm)].map(([, space, rule]) => [
        space.length,
        rule,
      ]);
      const allowed =
        name === "checks.yml"
          ? ["academy", "api", "admin"]
              .map((one) => [4, `needs.changes.outputs.${one} == 'true'`])
              .concat([[4, "always()"]])
          : conditions.map(() => [8, "always()"]);
      assert.deepEqual(conditions, allowed, name);
    }
  });
  it("read the report of every run of tests", () => {
    for (const { name, text } of files) {
      const written = text.match(/--reporter=(list,)?json/g)?.length ?? 0;
      assert.equal(text.match(/report\.mjs /g)?.length ?? 0, written, name);
    }
  });
  it("give every job to the last one", () => {
    const { text } = files.find(({ name }) => name === "checks.yml");
    const jobs = [...text.slice(text.indexOf("\njobs:")).matchAll(/^ {2}([a-z-]+):$/gm)];
    const [, needs] = text.match(/needs: \[(.*)\]/);
    assert.deepEqual(
      [...needs.split(", "), "all"],
      jobs.map(([, job]) => job),
    );
  });
});
