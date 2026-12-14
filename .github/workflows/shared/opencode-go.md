---
# Not measurable when using this custom engine
max-daily-ai-credits: -1
engine:
  id: opencode-go
  display-name: OpenCode Go
  description: OpenCode CLI against the OpenCode Go inference endpoint
  experimental: true
  auth:
    - role: api-key
      secret: OPENCODE_GO_API_KEY
  behaviors:
    capabilities:
      tools-allowlist: true
      bash-command-allowlist: true
    network:
      defaults:
        - opencode.ai
    installation:
      package-manager: npm
      package-name: "@opencode/cli"
      version: "2.0.27"
      step-name: Install OpenCode CLI
      binary-name: opencode
      include-node-setup: true
      post-install-scripts: true
      verify-command: opencode --version
      verify-step-name: Verify OpenCode CLI
    mcp:
      config-path: /tmp/gh-aw/opencode-config.json
      config-adapter: |
        const { loadGatewayContext, filterAndTransformServers, rewriteUrl, writeSecureOutput } = require("./convert_gateway_config_shared.cjs");
        const context = loadGatewayContext();
        const servers = filterAndTransformServers(context.servers, context.cliServers, (name, entry) => {
          if (typeof entry.url === "string") {
            return {
              type: "remote",
              url: rewriteUrl(entry.url, context.urlPrefix),
              disabled: false,
              codemode: false,
              oauth: false,
              ...(entry.headers ? { headers: entry.headers } : {}),
            };
          }
          const command = Array.isArray(entry.command) ? entry.command : typeof entry.command === "string" ? [entry.command] : null;
          if (command) {
            return {
              type: "local",
              command: [...command, ...(Array.isArray(entry.args) ? entry.args : [])],
              environment: entry.env || {},
              disabled: false,
              codemode: false,
            };
          }
          throw new Error(`OpenCode cannot render gateway MCP server ${name}: no url or command`);
        });
        const config = {
          update: "disable",
          share: "disabled",
          providers: {
            go: {
              name: "OpenCode Go",
              package: "@opencode/ai/providers/openai-compatible",
              settings: {
                baseURL: "https://opencode.ai/inference/go/openai/v1",
                apiKey: "{env:OPENCODE_GO_API_KEY}",
              },
              models: {
                "deepseek-v4.1-flash": { name: "DeepSeek V4.1 Flash" },
              },
            },
          },
          mcp: { servers },
        };
        writeSecureOutput("/tmp/gh-aw/opencode-config.json", JSON.stringify(config, null, 2));
    execution:
      command-name: opencode
      args: [run, --standalone, --format, json, --agent, build, --auto]
      step-name: Run OpenCode
      model-env-var: OPENCODE_MODEL
      write-timestamp: true
      env:
        OPENCODE_CONFIG: /tmp/gh-aw/opencode-config.json
        OPENCODE_DISABLE_AUTOUPDATE: "1"
        OPENCODE_DISABLE_MODELS_FETCH: "1"
        OPENCODE_EFFORT: high
        NO_COLOR: "1"
        XDG_CACHE_HOME: /tmp/opencode-cache
        XDG_CONFIG_HOME: /tmp/opencode-config
        XDG_DATA_HOME: /tmp/opencode-data
        XDG_STATE_HOME: /tmp/opencode-state
    log-parser: |
      function parseLog(logContent) {
        return require("./parse_opencode_log.cjs").parseOpenCodeLog(logContent);
      }
    harness-script: |
      const { readFileSync } = require("fs");
      const { spawnSync } = require("child_process");

      const [command, ...args] = process.argv.slice(2);
      if (!command) throw new Error("OpenCode command is required");

      const configPath = process.env.OPENCODE_CONFIG;
      if (!configPath) throw new Error("OPENCODE_CONFIG is required");
      const config = JSON.parse(readFileSync(configPath, "utf8"));

      // gh-aw exposes tools by their declared names, so Code Mode's execute
      // tool only hides them behind a tools.* bridge and confuses the model.
      config.permissions = [
        ...(Array.isArray(config.permissions) ? config.permissions : []),
        { action: "execute", resource: "*", effect: "deny" },
      ];

      // gh-aw validates tools.bash against the declared capabilities but does not
      // pass the resulting policy to custom engines, so only full disable and
      // allow-all are honored here. Workflows that allow bash set
      // OPENCODE_ALLOW_BASH=1; everything else keeps shell denied.
      if (process.env.OPENCODE_ALLOW_BASH !== "1") {
        config.permissions.push({ action: "shell", resource: "*", effect: "deny" });
      }

      const prompt = readFileSync(process.env.GH_AW_PROMPT, "utf8");
      const env = { ...process.env, OPENCODE_CONFIG_CONTENT: JSON.stringify(config) };
      delete env.OPENCODE_CONFIG;

      // OpenCode shells out to ripgrep for its grep tool; AWF's agent image has
      // no rg, so the pre-agent step stages one under the mounted gh-aw directory.
      const rgBin = process.env.RUNNER_TEMP ? `${process.env.RUNNER_TEMP}/gh-aw/bin` : "";
      if (rgBin) env.PATH = `${rgBin}:${env.PATH || ""}`;

      const model = process.env.OPENCODE_EFFORT
        ? `${process.env.OPENCODE_MODEL}#${process.env.OPENCODE_EFFORT}`
        : process.env.OPENCODE_MODEL;
      const result = spawnSync(
        command,
        [...args, "--model", model],
        { input: prompt, env, stdio: ["pipe", "inherit", "inherit"] }
      );
      if (result.error) throw result.error;
      process.exitCode = result.status ?? 1;
---

# OpenCode Go

OpenCode CLI against the OpenCode Go inference endpoint with DeepSeek V4.1
Flash. Native MCP servers come from the gateway adapter; the harness merges
them into the per-run OpenCode configuration and pipes the prompt on stdin.

`tools.bash` handling is limited to the two forms this repository uses:

`OPENCODE_EFFORT` appends a model variant (`low`, `high`, `max`) to `--model`,
since gh-aw model tokens reject `#`. It defaults to `high` in the engine and a
workflow can override it through `engine.env`.

Code Mode is denied so the MCP tools stay visible under their declared names,
which is what gh-aw's prompts reference. The companion
`shared/opencode-go-ripgrep.md` import stages `rg`; the AWF agent image has none,
and OpenCode would otherwise try to download it at run time.

- `bash: false` — shell is denied unless the workflow sets `OPENCODE_ALLOW_BASH=1`.
- `bash: true` / `bash: ["*"]` — the workflow sets `OPENCODE_ALLOW_BASH=1`.

gh-aw accepts per-command allowlists for behavior-defined engines but does not
forward the list, so this engine cannot enforce one.

The engine uses the provider adapters bundled with the pinned CLI, so it never
installs provider packages at run time. `OPENCODE_DISABLE_MODELS_FETCH` and
`OPENCODE_DISABLE_AUTOUPDATE` keep startup from calling models.dev or the update
endpoint; `opencode.ai` is the only host the agent needs.

The engine calls OpenCode Go directly, outside AWF's inference proxy, so
`max-ai-credits` is not a per-run token cap here; the OpenCode Go plan quota is.

For the same reason the imported `max-daily-ai-credits: -1` disables the daily
guardrail: with no proxied accounting, gh-aw can only substitute the full
per-run maximum as an estimate, which trips the guardrail regardless of actual
usage. A workflow that can report usage through AWF can re-enable it by setting
its own `max-daily-ai-credits`.
