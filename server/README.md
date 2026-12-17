# asbplayer backend

The asbplayer backend server. Allows asbplayer-related state to be accessed through an asbplayer account. Accounts are accessible through either passkeys (WebAuthn) or federated OIDC/OAuth2. Auth is delegated to third parties to minimize user friction and reduce the amount of security-sensitive code.

## Code generation

`sqlc` and `oapi-codegen` are used to generate data and HTTP API bindings.

```sh
cd server
go generate ./...
```

## Tests

Run tests against SQLite:

```
# Runs tests against SQLite
go test ./...

#Runs tests against Postgres
ASB_TEST_USE_TESTCONTAINERS=1 go test ./...

```

## Run

```sh
cd server
# After configuring the server with e.g. an .env.local file in the same directory
go run cmd/server/main.go
```

## Configuration (environment)

| Variable                  | Default                                               | Notes                                                                                                                                                                                                                                                                                                                                                                   |
| ------------------------- | ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PUBLIC_URL`              | `http://localhost:8080`                               | External base URL, no path                                                                                                                                                                                                                                                                                                                                              |
| `LISTEN_ADDR`             | `:8080`                                               |                                                                                                                                                                                                                                                                                                                                                                         |
| `DATABASE_URL`            | unset                                                 | `postgres://...` if unset uses SQLite at `DATABASE_PATH`                                                                                                                                                                                                                                                                                                                |
| `DATABASE_PATH`           | `authserver.db`                                       | SQLite file                                                                                                                                                                                                                                                                                                                                                             |
| `JWT_SIGNING_KEY_PEM`     | unset                                                 | ES384 signing key PEM supplied directly. Required when `DATABASE_URL` is set. Every replica must use the same key or startup fails fast. When unset, the server uses a file under `SECRETS_DIR`.                                                                                                                                                                        |
| `SECRETS_DIR`             | `dirname(DATABASE_PATH)`                              | Signing key directory                                                                                                                                                                                                                                                                                                                                                   |
| `WEBAUTHN_RP_ID`          | registrable domain of `PUBLIC_URL`                    | WebAuthn RP ID. Must be a registrable-domain suffix of every `WEBAUTHN_ORIGINS` host. The default assumes the app and API share a registrable domain, for example `app.asbplayer.dev` and `api.asbplayer.dev`. If the app is on another registrable domain, set this explicitly to the app origin registrable domain (for example `bar.com` for `https://app.bar.com`). |
| `WEBAUTHN_ORIGINS`        | `PUBLIC_URL`                                          | Comma-separated WebAuthn (passkey) RP origins. Also allowed to call the API cross-origin for the app page. Each host must be under `WEBAUTHN_RP_ID`. The web app origin serving `/auth` must be included.                                                                                                                                                               |
| `CORS_ORIGINS`            | `chrome-extension://hkledmpjpaehamkiehglnbelcpdflcab` | Separate API CORS-only allowlist for origins that are not WebAuthn RP origins (`chrome-extension://...`, `moz-extension://...`, `https://...`)                                                                                                                                                                                                                          |
| `ACCESS_TOKEN_TTL`        | `15m`                                                 |                                                                                                                                                                                                                                                                                                                                                                         |
| `REFRESH_IDLE_EXPIRY`     | `4320h` (180d)                                        | Sliding expiry with no absolute cap while active                                                                                                                                                                                                                                                                                                                        |
| `REFRESH_TOKEN_RETENTION` | `24h`                                                 | How long used refresh tokens are retained in an active family for reuse detection before pruning on rotation. Must be at least `REFRESH_GRACE_WINDOW`                                                                                                                                                                                                                   |
| `CLIENT_LOGIN_URL`        | required                                              | Login UI URL (e.g. `https://app.asbplayer.dev/auth`)                                                                                                                                                                                                                                                                                                                    |
| `SESSION_CLIENT_ID`       | `asbplayer-extension`                                 | Static client ID for the session protocol                                                                                                                                                                                                                                                                                                                               |
| `SESSION_REDIRECT_URIS`   | unset                                                 | Comma-separated allowed redirect URIs for the session client. Used to serve initial redirect from the `authorize` endpoint.                                                                                                                                                                                                                                             |
| `OIDC_PROVIDERS_FILE`     | unset                                                 | JSON file of OIDC and OAuth2 identity providers. Unset disables federation. Secrets resolve from `OIDC_<NORMALIZED_ID>_CLIENT_SECRET` or `OIDC_<NORMALIZED_ID>_CLIENT_SECRET_FILE`.                                                                                                                                                                                     |

## Federated login (OIDC and OAuth2)

`OIDC_PROVIDERS_FILE` points at a JSON file:

```json
{
    "providers": [
        {
            "id": "github",
            "name": "GitHub",
            "kind": "oauth2",
            "issuer": "https://github.com",
            "client_id": "github-client-id",
            "scopes": ["read:user"],
            "authorization_endpoint": "https://github.com/login/oauth/authorize",
            "token_endpoint": "https://github.com/login/oauth/access_token",
            "userinfo_endpoint": "https://api.github.com/user"
        },
        {
            "id": "discord",
            "name": "Discord",
            "kind": "oauth2",
            "issuer": "https://discord.com",
            "client_id": "discord-client-id",
            "scopes": ["identify"],
            "authorization_endpoint": "https://discord.com/oauth2/authorize",
            "token_endpoint": "https://discord.com/api/oauth2/token",
            "userinfo_endpoint": "https://discord.com/api/users/@me"
        }
    ]
}
```

- `kind` defaults to `oidc` and uses discovery/JWKS/ID-token verification. `oauth2` uses explicit endpoints and fetches the stable user ID from `userinfo_endpoint` (`subject_field` defaults to `id`).
- Client secrets are not stored in this file. Set `OIDC_GITHUB_CLIENT_SECRET` and `OIDC_DISCORD_CLIENT_SECRET`, or point the corresponding `_FILE` variables at mounted secret files.
- Register `${PUBLIC_URL}/auth/oidc/callback` as the callback URL at each provider.

## Docker (self-host)

```sh
docker build -t asbplayer-server .
docker run --rm -p 8080:8080 -v authdata:/data \
  -e PUBLIC_URL=https://auth.example.com \
  -e DATABASE_PATH=/data/authserver.db \
  -e WEBAUTHN_RP_ID=example.com \
  -e WEBAUTHN_ORIGINS=https://app.example.com \
  -e CORS_ORIGINS=https://app.example.com,chrome-extension://hkledmpjpaehamkiehglnbelcpdflcab \
  -e SESSION_REDIRECT_URIS=https://hkledmpjpaehamkiehglnbelcpdflcab.chromiumapp.org/ \
  -e "CLIENT_LOGIN_URL=https://app.example.com/auth" asbplayer-server
```
