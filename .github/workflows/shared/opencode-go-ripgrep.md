---
pre-agent-steps:
  - name: Install ripgrep for OpenCode
    run: |
      set -euo pipefail
      version=14.1.1
      archive="ripgrep-${version}-x86_64-unknown-linux-musl.tar.gz"
      sha256="4cf9f2741e6c465ffdb7c26f38056a59e2a2544b51f7cc128ef28337eeae4d8e"
      mkdir -p "${RUNNER_TEMP}/gh-aw/bin"
      curl -fsSL -o "${RUNNER_TEMP}/gh-aw/${archive}" \
        "https://github.com/BurntSushi/ripgrep/releases/download/${version}/${archive}"
      echo "${sha256}  ${RUNNER_TEMP}/gh-aw/${archive}" | sha256sum -c -
      tar -xz -C "${RUNNER_TEMP}/gh-aw/bin" --strip-components=1 \
        -f "${RUNNER_TEMP}/gh-aw/${archive}" \
        "ripgrep-${version}-x86_64-unknown-linux-musl/rg"
      "${RUNNER_TEMP}/gh-aw/bin/rg" --version
---

# Ripgrep for OpenCode

OpenCode's `grep` tool shells out to `rg`, which the AWF agent image does not
include. This stages a pinned static build under `${RUNNER_TEMP}/gh-aw/bin`,
which the engine harness prepends to `PATH`.
