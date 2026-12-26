# Changelog

## 1.1.12

- The indexer can run a second command (`syncRecoveryCommand` in `config.json`) once the FlashAir can be read again after an outage it reported with `syncFailureCommand`. Nothing changes while it is unset.

## 1.1.11

- The indexer can run a command of your choice (`syncFailureCommand` in `config.json`) when the FlashAir has been unreadable for 24 hours. Nothing changes while it is unset.

## 1.1.10

- The server can accept two bearer tokens for a while: `RESMED_DATA_MCP_TOKEN` and, when set, `RESMED_DATA_MCP_TOKEN_PREVIOUS`, so a token can be changed without cutting off programs that still hold the old one.
- `npm test` installs the lint tools it checks with, so the publish workflow passes. 1.1.9 was tagged on GitHub but never reached npm because of that.

## 1.1.8

- A Keychain read failure other than "item not found" (a locked keychain, denied access) now stops `serve` and `http-token` with an error instead of being treated as a missing token. Before, it would generate a new token and overwrite the stored one. Only `security` exit 44 (item not found) creates a token.

## 1.1.7

- `resmed-data-mcp http-token` prints only the Keychain token again (creating it if missing), even when `RESMED_DATA_MCP_TOKEN` is set in the calling shell. In 1.1.6 it printed that variable instead and skipped creating a missing Keychain item. The server still reads the variable first.

## 1.1.6

- The HTTP server reads its bearer token from `RESMED_DATA_MCP_TOKEN` first (when set and not empty) and falls back to the Keychain item `resmed-data-mcp-http` / `http-auth-token` as before, so it can start under a secrets manager that injects the token. Nothing changes when the variable is unset.

## 1.1.5

- Shorten the npm package description to fit npm's 255-character limit (1.1.4's was cut off on the registry).

## 1.1.4

- Rewrite the npm package description for general users and to match what the package does.

## 1.1.3

- Refresh dependencies within existing ranges: `@modelcontextprotocol/sdk` 1.32.2, `zod` 4.6.7 and `body-parser` 2.4.0 (high advisories GHSA-mrhx-c7xc-m3w5 and GHSA-27r3-jxmh-p828).
- README: document the required bearer token and decoded EDF+ event annotations.

## 1.1.0

- Use a generic FlashAir default; existing local configuration remains authoritative.
- Replace personal paths, hostnames and private network examples with neutral examples.
- Add staged, full-history CI and package privacy/secret gates before publication.
- Document synthetic CPAP fixtures and preserve home-derived local data paths.
