# MCP Client Configs

Copy-ready configuration for connecting an agent client to the ZentrixPay MCP
server. Every block below is complete — paste it, fix the path, restart the
client.

The server speaks MCP over **stdio**: the client launches `node
/path/to/zentrixpay/mcp/dist/index.js` and talks to it over stdin/stdout. There
is no port, no HTTP endpoint, and no daemon to keep running.

**Build it first** — the configs point at `dist/`, not `src/`:

```bash
cd zentrixpay/mcp
pnpm install
pnpm build          # produces mcp/dist/index.js
```

Use an **absolute path** everywhere below. Most clients launch the server with
an unpredictable working directory, so a relative path silently fails to start.

On Windows, read [Windows notes](#windows-notes) first: it covers installing
Node.js, writing Windows paths in these configs, and the PowerShell versions of
the commands.

Already connected to the server through one client and want to add it to
another? Call the `zentrixpay_client_config` tool (pass `client`, e.g.
`"cursor"`, or omit it for every client) — it emits the same blocks as this
page, but pre-filled with this running process's actual entrypoint path and
detected network profile instead of the placeholder path and testnet
defaults shown here.

---

## Claude Code

CLI (recommended — writes the config for you):

```bash
claude mcp add zentrixpay node /absolute/path/to/zentrixpay/mcp/dist/index.js
```

With environment variables, and scoped to a single project:

```bash
claude mcp add zentrixpay \
  --scope project \
  --env STELLAR_NETWORK=testnet \
  --env ZENTRIXPAY_URL=https://mindvault-hyr3.onrender.com \
  -- node /absolute/path/to/zentrixpay/mcp/dist/index.js
```

Project scope writes `.mcp.json` in the repo root, which you can also create by
hand and commit:

```json
{
  "mcpServers": {
    "zentrixpay": {
      "command": "node",
      "args": ["/absolute/path/to/zentrixpay/mcp/dist/index.js"],
      "env": {
        "STELLAR_NETWORK": "testnet",
        "ZENTRIXPAY_URL": "https://mindvault-hyr3.onrender.com"
      }
    }
  }
}
```

Verify with `claude mcp list`, then ask the agent to run `zentrixpay_browse`.

## Claude Desktop

Edit `claude_desktop_config.json`:

- macOS — `~/Library/Application Support/Claude/claude_desktop_config.json`
- Windows — `%APPDATA%\Claude\claude_desktop_config.json`
- Linux — `~/.config/Claude/claude_desktop_config.json`

```json
{
  "mcpServers": {
    "zentrixpay": {
      "command": "node",
      "args": ["/absolute/path/to/zentrixpay/mcp/dist/index.js"],
      "env": {
        "STELLAR_NETWORK": "testnet"
      }
    }
  }
}
```

Restart Claude Desktop after saving — it reads the file only at launch.

## Codex

```bash
codex mcp add zentrixpay -- node /absolute/path/to/zentrixpay/mcp/dist/index.js
```

Or by hand in `~/.codex/config.toml`:

```toml
[mcp_servers.zentrixpay]
command = "node"
args = ["/absolute/path/to/zentrixpay/mcp/dist/index.js"]

[mcp_servers.zentrixpay.env]
STELLAR_NETWORK = "testnet"
```

## Cursor

`.cursor/mcp.json` in the project (or `~/.cursor/mcp.json` for every project):

```json
{
  "mcpServers": {
    "zentrixpay": {
      "command": "node",
      "args": ["/absolute/path/to/zentrixpay/mcp/dist/index.js"],
      "env": {
        "STELLAR_NETWORK": "testnet"
      }
    }
  }
}
```

## VS Code (GitHub Copilot agent mode)

`.vscode/mcp.json` in the workspace:

```json
{
  "servers": {
    "zentrixpay": {
      "type": "stdio",
      "command": "node",
      "args": ["/absolute/path/to/zentrixpay/mcp/dist/index.js"],
      "env": {
        "STELLAR_NETWORK": "testnet"
      }
    }
  }
}
```

## Windsurf

`~/.codeium/windsurf/mcp_config.json`:

```json
{
  "mcpServers": {
    "zentrixpay": {
      "command": "node",
      "args": ["/absolute/path/to/zentrixpay/mcp/dist/index.js"],
      "env": {
        "STELLAR_NETWORK": "testnet"
      }
    }
  }
}
```

## Any other MCP client

Anything that can launch a stdio MCP server works with:

| Setting     | Value                                            |
| ----------- | ------------------------------------------------ |
| Transport   | stdio                                            |
| Command     | `node`                                           |
| Arguments   | `/absolute/path/to/zentrixpay/mcp/dist/index.js` |
| Environment | see below (all optional on testnet)              |

---

## Windows notes

Everything above works on Windows; only paths, shells and `PATH` handling
differ.

### Install Node.js and pnpm

The server needs **Node.js 20 or newer**. In PowerShell:

```powershell
winget install OpenJS.NodeJS.LTS   # or the installer from https://nodejs.org
corepack enable                    # provides pnpm (or: npm install -g pnpm)
node -v                            # v20.x or newer
```

Open a **new** terminal after installing so the updated `PATH` is picked up.
Then build as usual:

```powershell
cd zentrixpay\mcp
pnpm install
pnpm build          # produces mcp\dist\index.js
```

### Writing Windows paths in configs

JSON treats `\` as an escape character, so `"C:\Users\you\..."` with single
backslashes is **invalid JSON** and the client silently ignores the server.
Use forward slashes, which Node.js accepts on Windows:

```json
{
  "mcpServers": {
    "zentrixpay": {
      "command": "node",
      "args": ["C:/Users/you/zentrixpay/mcp/dist/index.js"],
      "env": {
        "STELLAR_NETWORK": "testnet"
      }
    }
  }
}
```

Doubled backslashes (`"C:\\Users\\you\\zentrixpay\\mcp\\dist\\index.js"`) also
work. Codex's TOML config accepts forward slashes too, or a single-quoted
literal string (`args = ['C:\Users\you\zentrixpay\mcp\dist\index.js']`).

To print the absolute path with forward slashes, run this from the repo root:

```powershell
(Resolve-Path mcp\dist\index.js).Path -replace '\\', '/'
```

### Claude Code in PowerShell

PowerShell continues lines with a backtick, not `\`. The one-line form avoids
the difference:

```powershell
claude mcp add zentrixpay --scope project --env STELLAR_NETWORK=testnet -- node C:/Users/you/zentrixpay/mcp/dist/index.js
```

### Claude Desktop config location

The file is `%APPDATA%\Claude\claude_desktop_config.json`. To open it from
PowerShell:

```powershell
notepad "$env:APPDATA\Claude\claude_desktop_config.json"
```

Fully quit Claude Desktop from the system tray (closing the window is not
enough) and start it again after editing.

### When the client cannot find `node`

Desktop apps started from the Start menu do not always see the `PATH` of your
terminal, especially with version managers such as nvm-windows or fnm. Put the
full path to `node.exe` in `command` instead:

```powershell
(Get-Command node).Source -replace '\\', '/'   # e.g. C:/Program Files/nodejs/node.exe
```

```json
{
  "mcpServers": {
    "zentrixpay": {
      "command": "C:/Program Files/nodejs/node.exe",
      "args": ["C:/Users/you/zentrixpay/mcp/dist/index.js"]
    }
  }
}
```

### Environment variables in a shell

Prefer the `env` block of the client config. To launch the server by hand for
a quick test, PowerShell sets a variable for the session like this:

```powershell
$env:STELLAR_NETWORK = "testnet"
node mcp\dist\index.js
```

(`set STELLAR_NETWORK=testnet` is the `cmd.exe` equivalent.)

### State file on Windows

`~` is your user profile, so the state file is
`%USERPROFILE%\.zentrixpay\state.json` (for example
`C:\Users\you\.zentrixpay\state.json`). Windows does not enforce the POSIX
`0600` mode the server sets: the file is protected by your user profile's
folder permissions instead. Do not put the repository or the state file in a
folder shared with other accounts.

---

## Environment variables

Every variable is optional: with none set, the server targets Stellar **testnet**
and the hosted ZentrixPay backend.

| Variable                              | Default                                                | Description                                                                                                       |
| ------------------------------------- | ------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `ZENTRIXPAY_URL`                      | `https://mindvault-hyr3.onrender.com`                  | ZentrixPay API base URL                                                                                           |
| `SPONSORED_ACCOUNT_URL`               | `https://stellar-sponsored-agent-account.onrender.com` | Sponsored wallet creation service                                                                                 |
| `STELLAR_NETWORK`                     | `testnet`                                              | Deployment target: `testnet` or `mainnet` (`pubnet`/`public` also accepted)                                       |
| `NETWORK`                             | from `STELLAR_NETWORK`                                 | x402 network id (`stellar:testnet` / `stellar:pubnet`)                                                            |
| `SOROBAN_RPC_URL`                     | preset for the network                                 | Soroban RPC (tx status, contract reads)                                                                           |
| `HORIZON_URL`                         | preset for the network                                 | Horizon (balance checks)                                                                                          |
| `USDC_CONTRACT_ID`                    | preset for the network                                 | USDC Stellar Asset Contract used by x402                                                                          |
| `VAULT_REGISTRY_CONTRACT_ID`          | testnet default; **required on mainnet**               | Deployed vault-registry contract                                                                                  |
| `ZENTRIXPAY_ALLOW_MAINNET`            | unset                                                  | Allows mainnet mutations without per-call confirmation. See [security notes](#security-notes)                     |
| `ZENTRIXPAY_METRICS`                  | unset                                                  | Set `1` to collect opt-in tool metrics ([docs](mcp-metrics.md))                                                   |
| `ZENTRIXPAY_MOCK`                     | unset                                                  | Set `1` for offline mock mode — no network, no funds, deterministic fixtures                                      |
| `ZENTRIXPAY_AUDIT_LOG`                | unset                                                  | Set `1` to log mutating tool calls to stderr (arguments and payloads are redacted)                                |
| `ZENTRIXPAY_AGENT_SECRET`             | unset                                                  | Stellar secret key `zentrixpay_import_wallet` reads when none is passed. See [security notes](#security-notes)    |
| `ZENTRIXPAY_PURCHASES_FILE`           | `~/.zentrixpay/purchases.json`                         | Where purchase receipts are stored, read by `zentrixpay_purchase_history` and `zentrixpay_export_receipts`        |
| `ZENTRIXPAY_MAX_AUTO_PAY_USDC`        | `10`                                                   | Ceiling on an x402 payment `zentrixpay_buy` will make without `maxAutoPayUsdc` ([docs](environment-variables.md)) |
| `ZENTRIXPAY_SESSION_SPEND_LIMIT_USDC` | unset                                                  | Cap on total USDC spent by paid calls in one server process; further payments are refused once reached            |
| `ZENTRIXPAY_MAX_AUTO_FEE_STROOPS`     | `100000`                                               | Ceiling on the network fee (in stroops) of a sponsored on-chain mutation                                          |
| `ZENTRIXPAY_PURCHASES_EPOCH`          | empty                                                  | State-file identity stamped on purchase receipts; receipts from a different epoch are ignored                     |
| `PLATFORM_WALLET_ADDRESS`             | unset                                                  | Platform payout wallet; `zentrixpay_wallet_balances` reports its balance next to the agent wallets                |
| `MCP_LOG_LEVEL`                       | `info`                                                 | Minimum stderr log level: `debug`, `info`, `warn` or `error`                                                      |

Overriding a network value without changing `STELLAR_NETWORK` is a common
mistake, so the server cross-checks them at startup and refuses to launch on a
genuine mismatch (for example a mainnet RPC with `STELLAR_NETWORK=testnet`).
`zentrixpay_network_profile` reports the resolved configuration and warns about
any override that diverges from the preset.

There is no `.env` file for the MCP server — variables come from the client
config or the shell that launches it. `mcp/.env.example` documents the same
variables for reference.

---

## State path

Wallets and publisher API keys are persisted so a restart does not lose the
agent's identity:

|             |                                                                                                           |
| ----------- | --------------------------------------------------------------------------------------------------------- |
| Path        | `~/.zentrixpay/state.json`                                                                                |
| Permissions | `0600` (owner read/write only), directory created on first write                                          |
| Contents    | Named wallet profiles: `{ publicKey, secretKey }` and the publisher API key per profile                   |
| Written by  | `zentrixpay_setup_wallet`, `zentrixpay_register`, `zentrixpay_use_profile`, `zentrixpay_restore_state`    |
| Cleared by  | `zentrixpay_reset` (active profile) or `zentrixpay_reset {"all": true}` (every profile, deletes the file) |

The path is fixed — it is the launching user's home directory, so each OS user
has an isolated store. Two clients pointed at the same build share that state.
Keep separate identities in separate **profiles** rather than separate files
(see [wallet profiles](mcp-wallet-profiles.md)).

To move an agent between machines, use `zentrixpay_backup_state` /
`zentrixpay_restore_state`: the blob is encrypted with a passphrase you supply
and contains no plaintext secrets. Copying `state.json` directly copies raw
secret keys and is not recommended.

---

## Network profile

|                   | Testnet (default)                      | Mainnet                                                     |
| ----------------- | -------------------------------------- | ----------------------------------------------------------- |
| `STELLAR_NETWORK` | `testnet`                              | `mainnet`                                                   |
| x402 network      | `stellar:testnet`                      | `stellar:pubnet`                                            |
| Soroban RPC       | `https://soroban-testnet.stellar.org`  | `https://soroban.stellar.org`                               |
| Horizon           | `https://horizon-testnet.stellar.org`  | `https://horizon.stellar.org`                               |
| USDC SAC          | `CBIELTK6…HMXQDAMA`                    | `CCW67TSZ…EO7SJMI75`                                        |
| Vault registry    | `CDQKUIAD…A72FJ3OD4` (shipped default) | none — deploy your own and set `VAULT_REGISTRY_CONTRACT_ID` |
| Funds at risk     | none (test USDC)                       | **real USDC**                                               |

Mainnet config, with the guardrail left on:

```json
{
  "mcpServers": {
    "zentrixpay-mainnet": {
      "command": "node",
      "args": ["/absolute/path/to/zentrixpay/mcp/dist/index.js"],
      "env": {
        "STELLAR_NETWORK": "mainnet",
        "VAULT_REGISTRY_CONTRACT_ID": "C...your deployed registry...",
        "ZENTRIXPAY_URL": "https://your-zentrixpay-api.example.com"
      }
    }
  }
}
```

Offline development, no backend or funded wallet required:

```json
{
  "mcpServers": {
    "zentrixpay-mock": {
      "command": "node",
      "args": ["/absolute/path/to/zentrixpay/mcp/dist/index.js"],
      "env": { "ZENTRIXPAY_MOCK": "1" }
    }
  }
}
```

Register both testnet and mainnet entries under different server names if you
need them side by side, and keep their wallets in separate profiles.

---

## Security notes

**The server holds spendable keys.** `~/.zentrixpay/state.json` contains Stellar
secret keys and publisher API keys in plaintext at mode `0600`. Anyone who can
read that file can spend the agent's USDC. Do not commit it, sync it to shared
storage, or copy it between machines unencrypted — use
`zentrixpay_backup_state` instead.

**Mainnet spends real money.** Tools that mutate state or spend funds
(`setup_wallet`, `register`, `publish`, `buy`, `register_onchain`, `reset`) are
blocked on mainnet unless the call passes `confirmMainnet: true`.
`ZENTRIXPAY_ALLOW_MAINNET=1` disables that prompt for the whole process — set it
only for unattended runs you have deliberately reviewed. Read-only tools are
never gated.

**Fund with what you intend to spend.** An agent's wallet can spend its entire
USDC balance across `buy` and verification fees. Keep only the working budget in
the agent's profile.

**Env values are not secrets, but paths are.** Nothing in the table above is a
credential, so an MCP config file is safe to commit — as long as it does not
point at a state file or wallet you would not share.

**Errors are redacted.** Tool output and diagnostics pass through a redactor
that masks Stellar secret keys, API keys, and bearer tokens, so a failure
transcript is safe to paste into an issue. Invalid arguments are rejected
without echoing the value back (see [tool argument
validation](mcp-tool-arguments.md)).

**Verify what you connect to.** `zentrixpay_network_profile` reports the live
network, RPC/Horizon URLs, and registry contract, and flags overrides that
diverge from the preset; `zentrixpay_registry_info` reports the contract the
server will read from. Run both after changing a config.

---

## Troubleshooting

| Symptom                                             | Cause / fix                                                                                                               |
| --------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| Client shows the server as failed                   | Path is wrong or `dist/` is not built. Run `pnpm build` in `mcp/`, use an absolute path.                                  |
| `Cannot find module …/dist/index.js`                | Same — the config points at `src/` or a stale path.                                                                       |
| Server exits at startup with a config error list    | A genuine env mismatch. The report names each variable and the expected value.                                            |
| Tools appear but every call errors with `No wallet` | Run `zentrixpay_setup_wallet` first; state lives per OS user.                                                             |
| Mainnet calls rejected with a guardrail message     | Expected — pass `confirmMainnet: true`, or set `ZENTRIXPAY_ALLOW_MAINNET=1`.                                              |
| Node not found                                      | The client may not inherit your shell `PATH`. Use an absolute node path (`/usr/local/bin/node`).                          |
| Windows: server never appears in the client         | Single backslashes in a JSON path make the file invalid. Use `C:/...` or `C:\\...` (see [Windows notes](#windows-notes)). |
| Windows: `'node' is not recognized`                 | Open a new terminal after installing Node.js, or set `command` to the full `node.exe` path.                               |
| Not sure if the install is correct                  | Call `zentrixpay_verify_install` — it checks Node.js version, env vars, and config locally (no network calls).            |

---

## Related

- [Pay-per-call MCP tools](mcp-pay-per-call.md) — discovering and calling paid APIs from an agent
- [Tool reference](mcp-tool-reference.md) — every tool with its description, grouped by function
- [Tool argument validation](mcp-tool-arguments.md)
- [Wallet profiles](mcp-wallet-profiles.md)
- [Metrics](mcp-metrics.md)
- [Smoke test](mcp-smoke-test.md)
- [Install verification](mcp-verify-install.md)
