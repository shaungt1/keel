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

## Filling in the registry name

The MCP Registry verifies that the publisher owns the server's name. With GitHub login, the name must start with `io.github.<github-username>/`. The repository ships with a placeholder that the publisher replaces in three places:

1. `mcpName` in `package.json`: `io.github.REPLACE-WITH-GITHUB-USERNAME/keel`.
2. `name` in `server.json`: the same value, which must match `mcpName` exactly.
3. `repository.url` in both files.

The registry also supports DNS-based verification, which allows a name under a domain the publisher controls.

---

## Publishing the npm package

Publishing to npm takes three commands:

```bash
npm run build
npm login
npm publish --access public
```

The `files` field in `package.json` limits the package to the built code, the skill, the assets, the docs, the README, the licence and `server.json`.

---

## Publishing the registry listing

Install the official `mcp-publisher` command-line tool from the registry project's releases, or with Homebrew (`brew install mcp-publisher`). Then validate, log in and publish:

```bash
mcp-publisher validate
mcp-publisher login github
mcp-publisher publish
```

The listing in `server.json` declares an npm package with stdio transport, and its description is at most 100 characters, which is the registry's limit. After publishing, the listing can be confirmed through the registry's search API:

```bash
curl "https://registry.modelcontextprotocol.io/v0.1/servers?search=io.github.<github-username>/keel"
```

The registry is in preview, and its documentation notes that breaking changes or data resets may occur before general availability.

---

## Optional: an MCPB bundle

An MCP Bundle (MCPB) packages a local server together with its runtime as one `.mcpb` archive, so people can install it without setting up Node.js. To list one in the registry, attach the `.mcpb` file to a GitHub or GitLab release, and add a package entry to `server.json` with `"registryType": "mcpb"`. The entry needs the release URL as `identifier`, which must contain the string "mcp", and the file's SHA-256 hash as `fileSha256`. Keel uses `better-sqlite3`, which contains compiled code, so a bundle must be built separately for each operating system and processor it supports.

---

## Conclusion

A release is one tested build published twice: once as the npm package that hosts run, and once as the registry listing that points to it. The registry name placeholder is the only part the publisher must fill in by hand.
