# Contributing to ZentrixPay

Thanks for your interest in contributing to ZentrixPay! This guide will walk you through setting up the project locally, understanding the repository layout, following our commit conventions, running tests, and picking up your first issue.

## Prerequisites

- **Node.js** — version 20 or newer (we recommend the latest LTS).
- **pnpm** — we use pnpm as our package manager. It is enabled via Corepack, which ships with Node.js.
- **Git** — for cloning and version control.

## Setup

1. **Fork and clone the repository**

   ```bash
   git clone https://github.com/<your-username>/zentrixpay.git
   cd zentrixpay
   ```

2. **Enable Corepack**

   Corepack manages the pnpm version pinned by the repository, so you don't need to install pnpm globally.

   ```bash
   corepack enable
   ```

3. **Install dependencies**

   ```bash
   pnpm install
   ```

   This installs dependencies for every package in the workspace.

4. **Verify your setup**

   Run the test suite (see [Running tests](#running-tests)) to confirm everything is wired up correctly.

## Package layout

ZentrixPay is a pnpm workspace (monorepo). The top-level directories are:

| Path        | Description                                                       |
| ----------- | ----------------------------------------------------------------- |
| `server/`   | Backend API and business logic.                                   |
| `web/`      | Frontend web application.                                         |
| `mcp/`      | Model Context Protocol (MCP) server and integrations.             |
| `contract/` | Smart contracts and related tooling.                              |
| `packages/` | Shared libraries and internal packages used across the workspace. |

Each directory is its own package with its own `package.json`, scripts, and tests. Use pnpm's workspace filters to target a specific package.

## Commit conventions

We enforce commit message conventions with [commitlint](https://commitlint.js.org/) using the [Conventional Commits](https://www.conventionalcommits.org/) format. Commits that don't conform will be rejected by the `commit-msg` hook.

The format is:

```
<type>(<optional scope>): <description>

[optional body]

[optional footer(s)]
```

Common types:

- `feat` — a new feature
- `fix` — a bug fix
- `docs` — documentation only changes
- `test` — adding or updating tests
- `refactor` — code change that neither fixes a bug nor adds a feature
- `chore` — build process, tooling, or dependency changes
- `ci` — CI configuration changes

Examples:

```
feat(server): add rate limiting to the payments endpoint
fix(web): correct balance formatting for zero values
docs: update CONTRIBUTING.md for ZentrixPay
```

Keep the description in the imperative mood and under ~72 characters. Reference issues in the footer when relevant, e.g. `Closes #123`.

## Running tests

Tests live alongside each package. Run them per package with pnpm's filter flag:

```bash
# Run tests for a single package
pnpm --filter server test
pnpm --filter web test
pnpm --filter mcp test
pnpm --filter contract test

# Run tests for all packages
pnpm -r test
```

You can also run a package's scripts directly from its directory:

```bash
cd server
pnpm test
```

Before opening a pull request, make sure the tests for every package you touched pass.

## Checking doc links

If you add, move or rename a Markdown file, or change a link in one, check the
links before you push. From the repository root:

```bash
pnpm install        # once, installs markdown-link-check
pnpm docs:links     # npm users: npm run docs:links
```

The script ([`scripts/check-doc-links.mjs`](scripts/check-doc-links.mjs)) runs
`markdown-link-check` on every `*.md` file in the repo, skipping
`node_modules`, `.git`, `dist` and `target`. It prints `ok` or `FAILED` per
file, lists each dead link under the file that failed, and exits with `1` if
any link is broken.

- **Repo-local links only by default.** Relative links (`docs/faq.md`,
  `../README.md`) and in-page anchors (`#running-tests`) are checked. External
  `http(s)://` links are skipped by
  [`.markdown-link-check.json`](.markdown-link-check.json) so CI does not fail
  when a third-party site is slow or rate-limits the runner.
- **External links on demand.** To check those too before a release or a big
  docs change, run:

  ```bash
  DOCS_LINKS_CHECK_EXTERNAL=1 pnpm docs:links
  ```

  In PowerShell: `$env:DOCS_LINKS_CHECK_EXTERNAL = "1"; pnpm docs:links`.

- **Single file.** To check only the file you edited:

  ```bash
  npx markdown-link-check -c .markdown-link-check.json docs/your-file.md
  ```

### In CI

The [Docs links workflow](.github/workflows/docs-links.yml) runs
`pnpm docs:links` on every pull request and every push to `main` that changes a
`*.md` file, `.markdown-link-check.json`, the script, the workflow itself,
`package.json` or `pnpm-lock.yaml`. It can also be started by hand from the
Actions tab (`workflow_dispatch`). `make check` runs the same command after the
tests, formatting and lint.

### Fixing a failure

- **Moved or renamed file:** update every link to it (`git grep "old-name.md"`).
- **Broken anchor:** anchors are the heading in lower case, with spaces turned
  into `-` and most punctuation removed (`## Running tests` becomes
  `#running-tests`). Renaming a heading breaks links to it.
- **Link to a file outside the repo or not committed yet:** link to the
  published URL instead, or leave the path as plain text in backticks.
- **A link that cannot pass in CI** (for example a page behind a login): add an
  `ignorePatterns` entry to `.markdown-link-check.json` in the same pull request
  and say why in its description. Prefer fixing the link.

## Finding and picking up issues

1. Browse the [issue tracker](https://github.com/<org>/zentrixpay/issues) and look for issues labeled **`good first issue`** or **`help wanted`** — these are ideal starting points.
2. Read the issue carefully, including any linked discussions or acceptance criteria.
3. Comment on the issue to let maintainers know you'd like to work on it. Wait for a maintainer to assign it to you before starting, to avoid duplicate work.
4. If you're unsure where to begin or the scope is unclear, ask questions in the issue thread — maintainers are happy to help.

## Opening a pull request

1. **Create a branch** off `main` with a descriptive name:

   ```bash
   git checkout -b feat/short-description
   ```

2. **Make your changes** and commit them following the [commit conventions](#commit-conventions).

3. **Run the tests** for the packages you changed and make sure they pass. If you
   touched any Markdown, also run `pnpm docs:links` (see
   [Checking doc links](#checking-doc-links)).

4. **Push your branch** and open a pull request against `main`.

5. **Fill out the PR description** — summarize the change, link the issue it closes (e.g. `Closes #123`), and note anything reviewers should pay attention to.

6. **Respond to review feedback.** A maintainer will review your PR; please address comments and push follow-up commits as needed.

## Merging to `main`

`main` is protected by the **Protect main** repository ruleset, defined in [`.github/rulesets/main.json`](.github/rulesets/main.json):

- **Required checks.** A PR can only merge when these checks pass:
  - `Typecheck, build, lint, and tests` and `Contract formatting, lint, and tests` (the `PR checks` workflow, `.github/workflows/pr.yml`)
  - `migrate` (the `Migrate CI` workflow, `.github/workflows/migrate-ci.yml`)
- **Up to date.** The branch must be up to date with `main` before it merges.
- **Merge queue.** PRs land through GitHub's merge queue, not by clicking merge directly. Choose **Merge when ready** and the queue rebuilds your PR on top of `main` plus every PR queued ahead of it, re-runs the required checks on that combined result (the `merge_group` trigger), and merges only if they pass. Two PRs that are each green alone but break each other together are caught here instead of on `main`.
- **No force pushes or deletion** of `main`.

A PR with a failing required check cannot be merged, and maintainers do not bypass the rule. If a check is failing on `main` itself, fix that first in its own PR.

Maintainers apply or update the ruleset with `scripts/apply-main-ruleset.sh` (needs admin rights; it calls the GitHub rulesets API), or import the JSON under **Settings → Rules → Rulesets → New ruleset → Import a ruleset**. When a required job is renamed or added, update `.github/rulesets/main.json`, give the workflow a `merge_group` trigger, and re-apply.

## Resolving merge conflicts

Several "Merge branch 'main' into …" commits have silently dropped or duplicated
code while resolving conflicts. When you merge or rebase `main` into your branch:

1. **Resolve each conflict deliberately.** Keep both sides' intent; don't just
   pick "ours" or "theirs" for a whole file. Watch for duplicated functions,
   imports and `try` blocks where both versions were kept.
2. **Review the merge diff**, not just your own changes:

   ```bash
   git diff main...HEAD      # everything your PR changes relative to main
   git show --remerge-diff HEAD   # what the merge commit itself changed
   ```

   Anything in there you didn't mean to touch is a sign code was lost.

3. **Re-run typecheck and tests after the merge**, even if they passed before:

   ```bash
   pnpm --filter server typecheck
   pnpm -r test
   ```

4. **Tick the conflict checklist item** in the PR template, and mention in the
   PR description which files had conflicts so reviewers can look at them.

Thanks again for contributing to ZentrixPay!
