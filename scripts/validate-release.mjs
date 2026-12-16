import { readFileSync } from "node:fs";

const readJson = (path) => JSON.parse(readFileSync(path, "utf8"));
const packageJson = readJson("package.json");
const packageLock = readJson("package-lock.json");
const server = readJson("server.json");
const changelog = readFileSync("CHANGELOG.md", "utf8");
const expectedName = "io.github.shaungt1/keel";
const expectedPackageName = "@shaungt1/keel-ai";
const expectedRepository = "git+https://github.com/shaungt1/keel.git";
const errors = [];

const requireEqual = (label, actual, expected) => {
  if (actual !== expected) {
    errors.push(`${label} must be ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
};

requireEqual("package.json mcpName", packageJson.mcpName, expectedName);
requireEqual("package.json name", packageJson.name, expectedPackageName);
requireEqual("server.json name", server.name, expectedName);
requireEqual("package.json repository URL", packageJson.repository?.url, expectedRepository);
requireEqual("package.json publish registry", packageJson.publishConfig?.registry, "https://registry.npmjs.org/");
requireEqual("package.json publish access", packageJson.publishConfig?.access, "public");
requireEqual("server.json repository URL", server.repository?.url, expectedRepository.replace(/^git\+/, "").replace(/\.git$/, ""));
requireEqual("package-lock.json version", packageLock.version, packageJson.version);
requireEqual("server.json version", server.version, packageJson.version);
requireEqual("server.json npm package", server.packages?.[0]?.identifier, packageJson.name);
requireEqual("server.json npm package version", server.packages?.[0]?.version, packageJson.version);
requireEqual("server.json registry type", server.packages?.[0]?.registryType, "npm");

if (packageJson.private === true) {
  errors.push("package.json must not be private");
}

if ((server.description ?? "").length > 100) {
  errors.push("server.json description must be at most 100 characters");
}

if (!new RegExp(`^## ${packageJson.version.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "m").test(changelog)) {
  errors.push(`CHANGELOG.md must contain a '## ${packageJson.version}' heading`);
}

const tag = process.argv[2];
if (tag) {
  requireEqual("release tag", tag.replace(/^refs\/tags\//, ""), `v${packageJson.version}`);
}

if (errors.length > 0) {
  console.error("Release validation failed:\n- " + errors.join("\n- "));
  process.exit(1);
}

console.log(`Release metadata is consistent for ${expectedName}@${packageJson.version}.`);
