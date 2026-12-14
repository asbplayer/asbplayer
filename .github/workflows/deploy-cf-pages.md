---
name: "Agent: Create app deploy branch"
description: |
  Prepares a deploy pull request from main to cf-pages with LLM-generated release notes, the app version tag, and a commit linking the app to the tag.

on:
  workflow_dispatch:

concurrency:
  group: deploy-cf-pages
  cancel-in-progress: false

model: go/deepseek-v4.1-flash
max-ai-credits: 10000 # Applies to AWF-proxied inference only; this engine calls OpenCode Go directly
engine:
  id: opencode-go
  env:
    OPENCODE_ALLOW_BASH: "1"

imports:
  - shared/opencode-go.md
  - shared/opencode-go-ripgrep.md

network:
  allowed:
    - defaults
    - opencode.ai

permissions: read-all

tools:
  edit:
  bash: true # Sandboxed by the AWF firewall; the agent job has no write-scoped token

timeout-minutes: 30

jobs:
  prepare:
    runs-on: ubuntu-latest
    permissions:
      contents: write
      pull-requests: read
    outputs:
      should_run: ${{ steps.deploy.outputs.should_run }}
      branch_name: ${{ steps.deploy.outputs.branch_name }}
    steps:
      - name: Checkout
        uses: actions/checkout@v7
        with:
          fetch-depth: 0
      - name: Prepare deploy branch
        id: deploy
        env:
          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
        run: |
          set -euo pipefail
          git config user.name "github-actions[bot]"
          git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
          gh auth setup-git # The compiler forces persist-credentials: false on checkout; use gh as the git credential helper

          git fetch origin main cf-pages --no-tags

          # If an open deploy PR's branch already contains the tip of main, there is
          # nothing new to deploy; the existing PR stands
          while read -r head_ref; do
            [ -z "$head_ref" ] && continue
            git fetch origin "$head_ref" --no-tags
            if git merge-base --is-ancestor origin/main "refs/remotes/origin/$head_ref"; then
              echo "should_run=false" >> "$GITHUB_OUTPUT"
              echo "Open deploy PR branch $head_ref already contains main; nothing to do."
              exit 0
            fi
          done < <(gh pr list --base cf-pages --state open --json headRefName -q '.[] | select(.headRefName | startswith("deploy/cf-pages")) | .headRefName')

          commit_count=$(git rev-list --count origin/cf-pages..origin/main)
          if [ "$commit_count" -eq 0 ]; then
            echo "should_run=false" >> "$GITHUB_OUTPUT"
            echo "No new commits on main since the last cf-pages deploy; nothing to do."
            exit 0
          fi

          # Unique branch per deploy cycle; a fresh branch never needs a force push
          branch_name="deploy/cf-pages-$(date +%Y%m%d-%H%M%S)"
          echo "branch_name=$branch_name" >> "$GITHUB_OUTPUT"
          echo "should_run=true" >> "$GITHUB_OUTPUT"
          echo "Deploying $commit_count new commit(s) from main to $branch_name"

          git checkout -B "$branch_name" origin/cf-pages
          if ! git merge origin/main --no-edit; then
            echo "Merge conflicts between main and cf-pages. Conflicting files:"
            git diff --name-only --diff-filter=U || true
            git merge --abort
            exit 1
          fi

          git push origin "$branch_name"

  agent:
    needs: [prepare]
    if: needs.prepare.outputs.should_run == 'true'

pre-agent-steps:
  - name: Fetch deploy refs
    env:
      DEPLOY_BRANCH: ${{ needs.prepare.outputs.branch_name }}
    run: |
      set -euo pipefail
      # The compiled agent checkout is shallow (fetch-depth: 1); un-shallow it so the
      # full ancestry of the deploy range is visible, otherwise collect-authors.sh
      # only sees the tips and the release notes lose commits and attribution.
      if [ "$(git rev-parse --is-shallow-repository)" = "true" ]; then
        git fetch --unshallow --no-tags origin
      fi
      git fetch --no-tags origin main cf-pages "$DEPLOY_BRANCH"
  - name: Collect commit authors
    env:
      GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
      DEPLOY_BRANCH: ${{ needs.prepare.outputs.branch_name }}
    run: |
      bash scripts/release-notes/collect-authors.sh origin/cf-pages "origin/$DEPLOY_BRANCH" deploy-authors.md
      echo "--- deploy-authors.md ---"
      cat deploy-authors.md

safe-outputs:
  threat-detection: false
  jobs:
    finalize-deploy:
      description: >-
        Create the cf-pages deploy pull request with the release notes, reserve the
        app version tag, and commit the version link. Call this tool exactly once,
        after composing the release notes.
      runs-on: ubuntu-latest
      permissions:
        contents: write
        pull-requests: write
      output: "Deploy pull request finalized"
      inputs:
        pr-body:
          description: Full release notes markdown for the deploy PR body
          required: true
          type: string
      steps:
        - name: Determine deploy branch
          env:
            GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
            GH_REPO: ${{ github.repository }}
          run: |
            # The deploy branch is unique per deploy cycle (deploy/cf-pages-<timestamp>);
            # the newest one is the current deploy
            branch=$(gh api "repos/$GH_REPO/git/matching-refs/heads/deploy/cf-pages-" --jq '[.[].ref | sub("refs/heads/"; "")] | sort | last // empty' 2>/dev/null || true)
            if [ -z "$branch" ]; then
              echo "No deploy/cf-pages-* branch found on origin"
              exit 1
            fi
            echo "DEPLOY_BRANCH=$branch" >> "$GITHUB_ENV"
        - name: Checkout deploy branch
          uses: actions/checkout@v7
          with:
            ref: ${{ env.DEPLOY_BRANCH }}
            fetch-depth: 0
        - name: Finalize deploy PR
          env:
            GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}
          run: |
            set -euo pipefail
            git config user.name "github-actions[bot]"
            git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
            gh auth setup-git # The compiler forces persist-credentials: false on checkout; use gh as the git credential helper

            # Select the last finalize_deploy item's full body (multi-line; jq -r emits real
            # newlines, so line-based filtering like `head -n 1` would truncate the body)
            pr_body=$(cat "$GH_AW_AGENT_OUTPUT" | jq -r '[.items[] | select(.type == "finalize_deploy")] | last | (.pr_body // ."pr-body")')
            if [ -z "$pr_body" ] || [ "$pr_body" = "null" ]; then
              echo "No finalize_deploy item found in agent output"
              exit 1
            fi
            echo "$pr_body" > release-notes.md

            existing=$(gh pr list --head "$DEPLOY_BRANCH" --base cf-pages --state open --json number -q '.[0].number // empty')
            if [ -n "$existing" ]; then
              gh pr edit "$existing" --body-file release-notes.md
              echo "Updated deploy PR #$existing"
              pr_number="$existing"
            else
              pr_url=$(gh pr create --base cf-pages --head "$DEPLOY_BRANCH" --title "Deploy cf-pages ($(date +%F))" --body-file release-notes.md)
              pr_number="${pr_url##*/}"
              echo "Created deploy PR #$pr_number"
            fi

            # Close superseded open deploy PRs so at most one deploy PR is open at a time
            gh pr list --base cf-pages --state open --json number,headRefName -q '.[] | select((.headRefName | startswith("deploy/cf-pages")) and .number != '"$pr_number"') | .number' | while read -r stale_pr; do
              [ -z "$stale_pr" ] && continue
              gh pr close "$stale_pr" --comment "Superseded by #$pr_number"
            done

            # Clean up stale deploy branches (their PRs are closed or merged)
            git ls-remote --heads origin 'refs/heads/deploy/cf-pages-*' | awk -F' refs/heads/' '{print $2}' | while read -r stale_branch; do
              [ -z "$stale_branch" ] && continue
              [ "$stale_branch" = "$DEPLOY_BRANCH" ] && continue
              git push origin --delete "$stale_branch"
            done

            # Reserve the app version tag from project.json. No GitHub release is
            # created. The first deploy of the day uses the bare tag; later ones
            # append .1, .2, ...
            version=$(date -u +%y.%m.%d)
            tag_template=$(jq -r '.releases.app.releaseTag' project.json)
            if ! [[ "$tag_template" == *'{{version}}'* ]]; then
              echo "::error::releases.app.releaseTag in project.json must contain {{version}}"
              exit 1
            fi
            tag_prefix=${tag_template%%\{\{version\}\}*}
            base_tag="${tag_template//\{\{version\}\}/$version}"
            tag="$base_tag"
            suffix=0
            while git ls-remote --exit-code origin "refs/tags/$tag" >/dev/null 2>&1; do
              suffix=$((suffix + 1))
              tag="$base_tag.$suffix"
            done
            echo "Reserved app version tag: $tag"

            echo "VITE_APP_VERSION_REPO_PATH=releases/tag/$tag" > client/.env.production
            git add client/.env.production
            if git diff --cached --quiet; then
              echo "Env file unchanged; skipping commit."
            else
              git commit -m "chore: link app version to $tag (deploy PR #$pr_number)"
              git push origin "$DEPLOY_BRANCH"
            fi

            # Create the tag after the commit so it points at the final tip
            git tag -a "$tag" -m "App deploy $version - release notes in PR #$pr_number"
            git push origin "refs/tags/$tag"

            # Delete tags from superseded or abandoned deploy cycles, but only when
            # the deploy PR is confirmed closed without merging. Deployed versions
            # link to their tag, so any other result keeps it.
            if [ -n "$tag_prefix" ]; then
              git fetch --no-tags origin "+refs/tags/${tag_prefix}*:refs/tags/${tag_prefix}*"
              for stale_tag in $(git tag --list "${tag_prefix}*"); do
                if [ "$stale_tag" = "$tag" ]; then
                  continue
                fi
                tagged_pr=$(git tag -l --format='%(contents:subject)' "$stale_tag" \
                  | grep -oE '#[0-9]+' | head -n1 | tr -d '#')
                if [ -z "$tagged_pr" ]; then
                  echo "Keeping $stale_tag: no deploy PR reference in its tag message"
                  continue
                fi
                pr_state=$(gh pr view "$tagged_pr" --json state,mergedAt,baseRefName \
                  --jq 'if .baseRefName != "cf-pages" then "wrong-base"
                        elif .mergedAt != null then "merged"
                        elif .state == "CLOSED" then "closed"
                        else "open" end' \
                  2>/dev/null) || pr_state="unknown"
                if [ "$pr_state" != "closed" ]; then
                  echo "Keeping $stale_tag (deploy PR #$tagged_pr: $pr_state)"
                  continue
                fi
                if git push origin --delete "refs/tags/$stale_tag" 2>/dev/null; then
                  echo "Deleted stale app version tag $stale_tag (deploy PR #$tagged_pr closed unmerged)"
                else
                  echo "::warning::Failed to delete stale app version tag $stale_tag"
                fi
              done
            fi

---

# Deploy cf-pages release notes

You are generating release notes for an asbplayer webapp deploy. The deploy branch `${{ needs.prepare.outputs.branch_name }}` merges `main` into `cf-pages`. Your release notes will become the body of the deploy pull request from `${{ needs.prepare.outputs.branch_name }}` to `cf-pages`, which deploys the web app.

## Input data

- `deploy-authors.md` in the workspace root: one line per commit, formatted `short-sha|pr-number-or-dash|author-handle-or-name|subject`, covering all commits in the deploy range.
- The full git history is available locally. The deploy range is `origin/cf-pages..origin/${{ needs.prepare.outputs.branch_name }}`.

## Investigation

Use the allowed read-only git commands to examine the changes in the deploy range. You may look at commit subjects, per-commit diffs, and combined diffs.

IMPORTANT: Only changes under `common/` and `client/` are relevant. The web app is built from those directories; `extension/`, `docs/`, `scripts/`, `loc/`, and other paths are NOT deployed to the web app and must not appear in the release notes. Use `git diff --stat origin/cf-pages..origin/${{ needs.prepare.outputs.branch_name }} -- common client` and per-commit path filtering to scope your analysis. Commits that touch only excluded paths must be omitted entirely. For mixed commits, describe only the portion relevant to `common/` and `client/`.

## Output

Once you have composed the release notes, call the `finalize_deploy` tool exactly once with a single input `pr-body` containing the complete release notes in exactly this structure (matching the style of the asbplayer extension release notes):

```markdown
## What's Changed
<one short paragraph summarizing the overall scope of the webapp changes>

### Enhancements
* <description> by [@handle](https://github.com/handle) in <link>

### Bug fixes
* <description> by [@handle](https://github.com/handle) in <link>

### QoL
* <description> by [@handle](https://github.com/handle) in <link>

## Contributors
* [@handle](https://github.com/handle) - <count> contribution(s)
```

Rules:

1. Group every relevant change under exactly one of `Enhancements` (new features or capabilities), `Bug fixes` (fix incorrect behavior), or `QoL` (quality-of-life improvements, refactors, dev tooling). Omit a section entirely if it has no entries. You may add `####` sub-groupings if several bullets clearly belong together (e.g. per-site subtitle detection).
2. Attribution and links: if the commit maps to a PR number (not `-`) in `deploy-authors.md`, link `https://github.com/asbplayer/asbplayer/pull/<number>`; otherwise link `https://github.com/asbplayer/asbplayer/commit/<full-or-short-sha>`. Use the handle from `deploy-authors.md` verbatim; if it is a plain name and email instead of a handle, render it as plain text with no link.
3. Write concise, user-facing descriptions (e.g. "Fix fullscreen subtitles becoming unselectable post mine"). Do not copy raw commit subjects when they are unclear; rephrase based on the actual diff.
4. `Contributors` lists each unique contributor across all bullets, sorted by contribution count descending. Count each bullet the contributor authored.
5. Never invent PR numbers, handles, or links — only use data present in `deploy-authors.md` or git output. If the deploy range contains no `common/` or `client/` changes, the release notes should be a single line: "No web app changes in this deploy." — still call the tool with it.
6. A change that spans multiple commits (including its merge commit) must appear as exactly one bullet, attributed once to its contributor — never count duplicate commits of the same PR separately.
7. Render handles as plain `@handle` links without code formatting, backticks, or escaping — including bot handles like `@dependabot[bot]`.
8. Keep the entire document under 60 lines.

You must call the `finalize_deploy` tool exactly once with the composed release notes; this is the only way the deploy PR is finalized. Do not use any commands other than the allowed read-only git commands. Do not attempt to push branches, create PRs via other means, or run any other commands.
