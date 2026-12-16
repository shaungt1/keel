# Publishing Keel

This document describes how a release of Keel is published: first the package to npm, then its listing to the MCP Registry, the public catalogue of MCP servers. It also describes the optional MCPB bundle, a format that lets people install Keel without installing Node.js. The registry stores only metadata, so the package must be on npm before the listing can be published.

---

## Before a release

Every release should pass the checks listed below:

1. Run `npm test`. Every test must pass.
2. Run `npm run catalogue` if any rule check type changed, so that the skill's catalogue reference matches the code. The tests fail if it does not.
3. Set the same version in `package.json` and in `server.json` (both the top-level `version` and the package's `version`). The server reads its own version from `package.json`.
4. Add the release to `CHANGELOG.md`.

---

## Authentication

Keel publishes as `io.github.shaungt1/keel`. The release workflow uses GitHub OIDC to prove control of that namespace. It needs the workflow permission `id-token: write`, but it needs no MCP Registry token, GitHub personal access token, DNS record or DNS private key.

The npm package also uses GitHub OIDC after its one-time bootstrap. On npm, configure the trusted publisher with these exact values:

1. Provider: GitHub Actions.
2. Organization or user: `shaungt1`.
3. Repository: `keel`.
4. Workflow filename: `publish-mcp.yml`.
5. Environment: leave blank.
6. Allowed action: `npm publish`.

The workflow uses a GitHub-hosted runner, Node.js 24 and an OIDC-capable npm CLI. No long-lived npm token is stored in GitHub.

---

## One-time npm bootstrap

npm requires the package to exist before its trusted publisher can be configured. For the first release only, add a publish-capable granular token as the `NODE_AUTH_TOKEN` GitHub Actions repository secret, then push the version tag. The release workflow uses that token only when the package version does not already exist.

After the first npm publication, configure the trusted publisher with the exact values above and remove the GitHub Actions secret. New trusted-publisher configurations must complete their first successful OIDC publication within two days. The `files` field in `package.json` limits the package to the built code, the skill, the assets, the docs, the README, the licence and `server.json`.

---

## Automated releases

The release metadata must use one version in `package.json`, `package-lock.json`, both version fields in `server.json`, and `CHANGELOG.md`. Validate it locally:

```bash
npm run release:check
npm test
```

Commit and push the release, then create and push the matching version tag:

```bash
git tag v0.2.1
git push origin v0.2.1
```

`.github/workflows/publish-mcp.yml` validates the tag and metadata, tests and builds Keel, publishes the npm package with OIDC when the version is not already present, verifies the signed `mcp-publisher` download, publishes through MCP Registry GitHub OIDC, verifies the exact Registry version, and creates the GitHub release. Re-running the same tag is safe because already-published npm and MCP versions are detected and skipped.

The listing in `server.json` declares an npm package with stdio transport, and its description is at most 100 characters, which is the Registry's limit. Confirm a release through the Registry API:

```bash
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.shaungt1%2Fkeel"
```

The registry is in preview, and its documentation notes that breaking changes or data resets may occur before general availability.

---

## Optional: an MCPB bundle

An MCP Bundle (MCPB) packages a local server together with its runtime as one `.mcpb` archive, so people can install it without setting up Node.js. To list one in the registry, attach the `.mcpb` file to a GitHub or GitLab release, and add a package entry to `server.json` with `"registryType": "mcpb"`. The entry needs the release URL as `identifier`, which must contain the string "mcp", and the file's SHA-256 hash as `fileSha256`. Keel uses `better-sqlite3`, which contains compiled code, so a bundle must be built separately for each operating system and processor it supports.

---

## Conclusion

A release is one tested build published twice: once as the npm package that hosts run, and once as the Registry listing that points to it. The one-time npm bootstrap is the only manual publication; later version tags drive the complete release through short-lived OIDC credentials.
