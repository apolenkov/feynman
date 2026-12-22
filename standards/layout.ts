// Shared structure by repository type: folders for eslint-plugin-project-structure (every file, not only TypeScript)
// and import layers for dependency-cruiser.
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import type { IForbiddenRuleType } from "dependency-cruiser";
import type { Config } from "eslint/config";
import {
  createFolderStructure,
  projectStructureParser,
  projectStructurePlugin,
} from "eslint-plugin-project-structure";

type LayoutProfile = "materials" | "site" | "toolset" | "monorepo" | "chezmoi" | "gradle";

/** Rules that a repository switches on together with moving its folders; until then they are off. */
const PARTS = ["limit-12", "no-dates", "no-test-folders"] as const;
type Part = (typeof PARTS)[number];

/** What a folder below may hold: our material, code, a published page with its parts, or names set by others. */
type RuleId = "content" | "code" | "page" | "foreign";

interface LayoutNode {
  readonly name?: string;
  readonly ruleId?: RuleId;
  /** The plugin declares its lists as mutable; nothing here changes them. */
  readonly children?: LayoutNode[];
}

export interface LayoutOptions {
  readonly rootDir: string;
  /** A closer description of a root folder; it replaces the profile node with the same name. */
  readonly trees?: LayoutNode[];
}

/** What standards.local.json states about the folders of a repository. */
interface LocalLayout {
  readonly profile: LayoutProfile;
  readonly parts: readonly Part[];
  /** Subject folders that no profile knows: folder name and what it holds. */
  readonly folders: readonly string[];
  /** Paths that wait for a move: pattern and reason. */
  readonly waiting: readonly string[];
}

const RECURSION_LIMIT = 16;
const TESTS = "(?:tests?|__tests__)";
const MONTH = "(?:0[1-9]|1[0-2])";
const DAY = "(?:0[1-9]|[12][0-9]|3[01])";
/** Hours, minutes and seconds of a migration stamp. */
const TIME = "(?:[0-9]{6})?";
/** 2026-10-12-room, 20261012_init, papers-2026-10; the digits must end there, so 20260199 is only a number. */
const DATED = `(?:[^/]*[^0-9/])?20[0-9]{2}(?:[-_.]?${MONTH}[-_.]?${DAY}${TIME}(?![0-9])|[-_.]${MONTH}(?![-_.]?[0-9]))[^/]*`;
const NUMBERED = "[^/]*-[0-9]+";

function except(...banned: readonly string[]): string {
  return `${banned.map((name) => `(?!${name}$)`).join("")}[^/]+`;
}

/** The plugin prints these names in its message, so each says what the folder name must not be. */
function namesFor(parts: readonly Part[]): Readonly<Record<string, string>> {
  const dates = parts.includes("no-dates") ? [DATED] : [];
  const tests = parts.includes("no-test-folders") ? [TESTS] : [];
  // A number at the end splits a full folder instead of naming a part of it.
  const numbers = parts.includes("limit-12") ? [NUMBERED] : [];
  return {
    "any-folder": except(),
    "folder-without-date-or-tests": except(...tests, ...dates),
    "folder-without-number-date-or-tests": except(...tests, ...dates, ...numbers),
    "docs-folder-without-date-or-tests-adr-for-decisions": except("decisions", ...tests, ...dates),
    // OpenSpec keeps finished changes in archive/ under a date.
    "change-without-date-or-archive": except(...dates.map(() => "archive"), ...tests, ...dates),
    "tests-until-they-lie-next-to-code": tests.length > 0 ? "(?!)" : TESTS,
  };
}

const FOLDER = "{folder-without-date-or-tests}";
const CODE_FOLDER = "{folder-without-number-date-or-tests}";
const DOCS_FOLDER = "{docs-folder-without-date-or-tests-adr-for-decisions}";
const CHANGE_FOLDER = "{change-without-date-or-archive}";
const TESTS_FOLDER = "{tests-until-they-lie-next-to-code}";
const ANY_FOLDER = "{any-folder}";
const ANY_FILE: LayoutNode = { name: "*" };
const README: LayoutNode = { name: "README.md" };

const CONTENT: LayoutNode[] = [ANY_FILE, { ruleId: "content" }];
const CODE: LayoutNode[] = [ANY_FILE, { ruleId: "code" }];
/** What a site serves, page by page. */
const PAGE_FILES: LayoutNode[] = [
  { name: "{kebab-case}.(html|css|js|json|xml|webmanifest)" },
  { name: "{kebab-case}.(svg|png|jpg|jpeg|gif|webp|avif|ico|woff2)" },
  { name: ".nojekyll" },
];
const PAGE: LayoutNode[] = [README, ...PAGE_FILES, { ruleId: "page" }];
/** Names below are set by another tool, or the folder keeps tests or material as received. */
const FOREIGN: LayoutNode[] = [ANY_FILE, { ruleId: "foreign" }];
const RULES = {
  content: { name: FOLDER, folderRecursionLimit: RECURSION_LIMIT, children: CONTENT },
  code: { name: CODE_FOLDER, folderRecursionLimit: RECURSION_LIMIT, children: CODE },
  page: { name: FOLDER, folderRecursionLimit: RECURSION_LIMIT, children: PAGE },
  foreign: { name: ANY_FOLDER, folderRecursionLimit: RECURSION_LIMIT, children: FOREIGN },
};

function folder(name: string, children: LayoutNode[] = CONTENT): LayoutNode {
  return { name, children };
}

/** Files that a tool or a hosting service looks for in the root. */
const ROOT_FILES: LayoutNode[] = [
  "(README|CHANGELOG|SECURITY|CONTRIBUTING|SUPPORT|CODE_OF_CONDUCT|REVIEW|AGENTS|CLAUDE).md",
  // Agents read CONTEXT.md and DESIGN.md; plugin and package catalogues look for the last two.
  "(CONTEXT|DESIGN|PRIVACY|THIRD_PARTY_NOTICES).md",
  "README.(ru|en).md",
  "LICENSE(-CONTENT)?",
  ".{any-folder}",
  "{kebab-case}(.{kebab-case})?.config.(ts|json|yml)",
  "(package|package-lock|cspell|eslint-suppressions|renovate|turbo|standards.local).json",
  "tsconfig(.{kebab-case})?.json",
  "(pnpm-lock|pnpm-workspace).yaml",
  "lefthook.yml",
  "lychee.toml",
  "knip.ts",
  "cspell-{kebab-case}.txt",
].map((name) => ({ name }));

const BASE: LayoutNode[] = [
  ...ROOT_FILES,
  folder(".(github|gitlab|githooks|lefthook|agents|claude|codex)(-plugin)?", FOREIGN),
  // Decisions of the repository live in docs/adr.
  folder("docs", [ANY_FILE, folder(DOCS_FOLDER)]),
  folder("openspec", [ANY_FILE, folder("specs"), folder("changes", [folder(CHANGE_FOLDER)])]),
  folder("standards"),
];

const SUBJECT_ROLES: LayoutNode[] = [
  README,
  { name: ".gitignore" },
  folder("(task|data|diagrams|docs|adr)"),
  folder("references", FOREIGN),
];
const PRODUCT_ROLES: LayoutNode[] = [...SUBJECT_ROLES, folder("(slides|site)")];

function group(name: string, roles: LayoutNode[]): LayoutNode {
  return folder(name, [README, folder(FOLDER, roles)]);
}

/** Docker and Make look for these in the root. */
const CONTAINER_FILES: LayoutNode[] = [
  { name: "Dockerfile(.{kebab-case})?" },
  { name: "docker-compose(.{kebab-case})?.yml" },
  { name: "Makefile" },
];

const PROFILES: Readonly<Record<LayoutProfile, LayoutNode[]>> = {
  // Subjects in groups; a repository with one subject keeps the same roles in the root.
  materials: [
    group("(products|courses)", PRODUCT_ROLES),
    group("architecture", SUBJECT_ROLES),
    folder("(task|data|diagrams|slides|site)"),
    folder("references", FOREIGN),
    folder("tools"),
    // The Backlog program names its cards and folders itself.
    folder("backlog", FOREIGN),
  ],
  site: [
    ...PAGE_FILES,
    { name: "robots.txt" },
    // GitHub Pages reads the domain from it.
    { name: "CNAME" },
    folder("site", [ANY_FILE, folder("(pages|styles|scripts|assets)")]),
    folder("(data|examples|scripts|skills|templates|tools|training|video)"),
    group("courses", PRODUCT_ROLES),
    // Snapshots that a course hands out stage by stage stay as they were published.
    folder("stages", FOREIGN),
    // Browser scenarios only; every other test lies next to its code.
    folder("tests", FOREIGN),
    // The root of a domain serves several publications: each is a folder of pages and nothing else.
    folder(FOLDER, PAGE),
  ],
  toolset: [
    { name: "plugin.json" },
    { name: "(install|uninstall).sh" },
    folder("(skills|plugins)", [folder(FOLDER)]),
    folder("src", [folder("(data|logic|io|entry)")]),
    // A plugin has agents, bin, commands, hooks, lib and rules; a skill has requirements with their checks and evals.
    folder("(agents|assets|bin|commands|evals|examples|hooks|lib)"),
    folder("(requirements|rules|scripts|tools)"),
    folder(TESTS_FOLDER, FOREIGN),
  ],
  monorepo: [
    ...CONTAINER_FILES,
    folder("(apps|packages)", [folder(CODE_FOLDER, CODE)]),
    // Prisma sets the names of the migrations.
    folder("prisma", [folder("migrations", FOREIGN), ...CODE]),
    folder("e2e", FOREIGN),
    // A sample project shows a foreign repository, so its names are not ours.
    folder("examples", FOREIGN),
    folder("(assets|deploy|eslint-config|scripts|tools)"),
  ],
  // A chezmoi name is the place in the home folder, so only scripts/ has names of our own.
  chezmoi: [
    ANY_FILE,
    // chezmoi also reads the shared data of .zz-last.
    folder(".(chezmoi{kebab-case}|zz-last)", FOREIGN),
    // The prefixes chezmoi knows for a folder; optional/names-chezmoi.yml names the same ones.
    folder("(remove|external|exact|private|readonly|dot)_{any-folder}", FOREIGN),
    folder("(bin|work)", FOREIGN),
    folder("scripts"),
  ],
  // Gradle sets src/main and src/test, Java sets the package folders.
  gradle: [
    ...CONTAINER_FILES,
    { name: "(build|settings).gradle.kts" },
    { name: "gradle.properties" },
    { name: "gradlew(.bat)?" },
    folder("(src|gradle)", FOREIGN),
    // Ansible, Grafana and Prometheus set the names of the server settings.
    folder("infrastructure", FOREIGN),
    folder("config"),
    folder("scripts"),
  ],
};

const LOCAL_FILE = "standards.local.json";
const OWN_FOLDER = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u;
const LOCAL_FIELDS = [
  ...["profile", "parts", "folders", "trees", "layout", "nest"],
  ...["eslint", "tsconfig", "tsconfigFiles", "checks", "layers"],
];
/** A pattern of an exception starts with the name of a folder or a file, so none covers the whole repository. */
export const NAMED_PATH = /^(?!\.{1,2}(?:\/|$))[^*?{}[\]()!|/]+(?:\/|$)/u;

/** Names with a reason each. */
function reasons(group: string, value: unknown): string[] {
  if (value === undefined) return [];
  if (typeof value !== "object" || value === null) throw new Error(`${group} is not an object`);
  return Object.entries(value).map(([name, reason]: [string, unknown]) => {
    if (typeof reason === "string" && reason.trim() !== "") return name;
    throw new Error(`${LOCAL_FILE} ${group}: '${name}' has no reason`);
  });
}

/** Paths that wait for a move, with a reason each. */
function waitingPaths(value: unknown): readonly string[] {
  const patterns = reasons("layout", value);
  const wide = patterns.find((pattern) => !NAMED_PATH.test(pattern));
  if (wide === undefined) return patterns;
  throw new Error(`${LOCAL_FILE} layout: '${wide}' must start with the name of a folder or a file`);
}

/** A list of names; any other kind of value would switch the setting off in silence. */
function list(field: string, value: unknown): unknown[] {
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  throw new Error(`${LOCAL_FILE}: ${field} is not a list`);
}

function known<Name extends string>(names: readonly Name[], value: unknown): Name {
  const found = names.find((name) => name === value);
  if (found !== undefined) return found;
  throw new Error(`${LOCAL_FILE}: ${JSON.stringify(value)} is none of ${names.join(", ")}`);
}

function readObject(path: string): Readonly<Record<string, unknown>> {
  const text = existsSync(path) ? readFileSync(path, "utf8") : "{}";
  return JSON.parse(text) as Readonly<Record<string, unknown>>;
}

/** Folders of NestJS applications: `"nest": ["apps/api"]`. An exact path; its package must depend on NestJS. */
export function nestFolders(rootDir: string): string[] {
  return list("nest", readObject(join(rootDir, LOCAL_FILE)).nest).map((value) => {
    const name = String(value);
    // The path is checked first: nothing outside the repository is read.
    const exact = name.split("/").every((part) => OWN_FOLDER.test(part));
    const { dependencies } = exact ? readObject(join(rootDir, name, "package.json")) : {};
    if (Object.hasOwn(dependencies ?? {}, "@nestjs/core")) return name;
    throw new Error(`${LOCAL_FILE} nest: '${name}' is not a folder of a NestJS package`);
  });
}

function localLayout(rootDir: string): LocalLayout {
  const local = readObject(join(rootDir, LOCAL_FILE));
  for (const field of Object.keys(local)) known(LOCAL_FIELDS, field);
  list("tsconfigFiles", local.tsconfigFiles);
  return {
    profile: known(Object.keys(PROFILES) as LayoutProfile[], local.profile),
    parts: list("parts", local.parts).map((part) => known(PARTS, part)),
    folders: reasons("folders", local.folders),
    waiting: waitingPaths(local.layout),
  };
}

/** Two names with nothing in common: a pattern that takes both takes any name. */
const UNRELATED = ["zq-probe", "Zq_9.x"];

function takesAnyName(name: string): boolean {
  const pattern = name
    .replaceAll(ANY_FOLDER, ".*")
    .replaceAll(/\{[^}]*\}/gu, "x")
    .replaceAll(/(?<![\])\\])\*/gu, ".*");
  const names = new RegExp(`^(?:${pattern})$`, "u");
  return UNRELATED.every((probe) => names.test(probe));
}

/** A closer description names what a folder holds. A pattern for any name or an empty list lets everything in. */
function closerTrees(trees: readonly LayoutNode[]): readonly LayoutNode[] {
  const open = trees.find((tree) =>
    [tree, ...(tree.children ?? [])].some(({ name = "", ruleId, children }) => {
      if (children === undefined) return ruleId === "foreign";
      return children.length === 0 || takesAnyName(name);
    }),
  );
  if (open === undefined) return trees;
  throw new Error(`trees: '${open.name ?? ""}' lets any folder in; name what it holds`);
}

function structureOf(local: LocalLayout, trees: readonly LayoutNode[]): LayoutNode[] {
  const allowed = new RegExp(
    `^${namesFor(local.parts)["folder-without-date-or-tests"] ?? ""}$`,
    "u",
  );
  const wrong = local.folders.find((name) => !OWN_FOLDER.test(name) || !allowed.test(name));
  if (wrong !== undefined) throw new Error(`${LOCAL_FILE} folders: '${wrong}' is not allowed`);
  const replaced = new Set(trees.map(({ name }) => name));
  const shared = [...BASE, ...PROFILES[local.profile]].filter(({ name }) => !replaced.has(name));
  return [...trees, ...local.folders.map((name) => folder(name)), ...shared];
}

/** Checks every file of the repository against the profile that standards.local.json names. */
export function layoutConfig({ rootDir, trees = [] }: LayoutOptions): Config[] {
  const local = localLayout(rootDir);
  const structure = createFolderStructure({
    // In a linked working copy .git is a file; ESLint does not skip it by itself.
    ignorePatterns: [".git", ".git/**", ...local.waiting],
    longPathsInfo: false,
    // By default the plugin takes the folder that holds node_modules, which may not be the root.
    projectRoot: rootDir,
    regexParameters: namesFor(local.parts),
    rules: RULES,
    structure: structureOf(local, closerTrees(trees)),
  });
  return [
    {
      // This parser reads nothing, so code keeps its own: with it every other rule would pass in silence.
      files: ["**"],
      ignores: ["**/*.{js,jsx,cjs,mjs,ts,tsx,cts,mts}"],
      languageOptions: { parser: projectStructureParser },
    },
    {
      files: ["**"],
      settings: { "project-structure/cache-location": join(rootDir, "node_modules") },
      plugins: { "project-structure": projectStructurePlugin },
      rules: { "project-structure/folder-structure": ["error", structure] },
    },
  ];
}

/** A test or its data by the suffix, the folder of its data (gate.test/), folders of tests and helpers, and checks of requirements. */
const TEST_CODE = String.raw`(?:\.(?:test|check|spec|fixtures?|cases)\.[cm]?[jt]sx?$|(?:^|/)(?:testing|tests?|__tests__|e2e|[^/]+\.test)/|^requirements/)`;

/** Import rules of every repository; it adds the layers of its own folders after them. */
export const standardLayerRules: IForbiddenRuleType[] = [
  {
    // The rule guards the load order: two modules that need each other while they start. An import of a type
    // disappears before the start, so a cycle with such a link never runs. "viaOnly" needs every link to be
    // a runtime one; a cycle with one type link is therefore no error.
    // Known limit: dependency-cruiser looks at one cycle per import. With tsPreCompilationDeps: true a shorter way
    // back through types may hide a runtime cycle of three and more modules; with false it is found.
    name: "no-circular",
    severity: "error",
    comment: "Modules that import each other at run time may start with an empty export.",
    from: {},
    to: { circular: true, viaOnly: { dependencyTypesNot: ["type-only", "type-import"] } },
  },
  {
    name: "code-without-tests",
    severity: "error",
    comment: "Working code imports no test, no test helper and no data of a test.",
    from: { pathNot: TEST_CODE },
    // A package may keep its public code in test/, as @playwright/test does.
    to: { path: TEST_CODE, pathNot: "(?:^|/)node_modules/" },
  },
  {
    name: "lib-lowest",
    severity: "error",
    comment: "lib is the bottom layer: it imports no other folder of the repository.",
    from: { path: "^(tools|scripts)/lib/", pathNot: TEST_CODE },
    to: { dependencyTypes: ["local"], pathNot: "^$1/lib/" },
  },
  {
    name: "subject-takes-own-and-shared",
    severity: "error",
    comment: "Subjects meet only through shared code: one subject does not import another.",
    from: { path: "^(products|courses|architecture)/([^/]+)/" },
    to: { path: "^(products|courses|architecture)/", pathNot: "^$1/$2/" },
  },
  {
    name: "shared-without-subjects",
    severity: "error",
    comment: "Shared code in tools/ does not depend on a subject.",
    from: { path: "^tools/" },
    to: { path: "^(products|courses|architecture)/" },
  },
  {
    name: "packages-without-apps",
    severity: "error",
    comment: "A package is shared code: it does not depend on an application.",
    from: { path: "^packages/" },
    to: { path: "^apps/" },
  },
  {
    name: "browser-without-node",
    severity: "error",
    comment: "Code that runs in the browser takes no Node module.",
    from: { path: String.raw`\.browser\.ts$` },
    to: { dependencyTypes: ["core"] },
  },
];
