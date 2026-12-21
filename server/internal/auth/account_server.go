package auth

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"time"

	"github.com/google/uuid"

	"github.com/asbplayer/asbplayer/server/internal/httpapi/accountapi"
	"github.com/asbplayer/asbplayer/server/internal/httpapi/common"
	"github.com/asbplayer/asbplayer/server/internal/httpx"
	"github.com/asbplayer/asbplayer/server/internal/store"
)

// accountHandler adapts the generated strict-server account resource interface
// to the auth app. All account operations read the account ID from the verified
// principal in context.
type accountHandler struct {
	store    Backend
	passkeys *passkeyService
	oidc     *oidcService
	now      func() time.Time
}

func errorResponse(description string) *string {
	return &description
}

func accountAuthMethod(method store.AuthMethod) common.AuthMethod {
	out := common.AuthMethod{
		Id:         method.ID,
		Kind:       common.Passkey,
		CreatedAt:  method.CreatedAt,
		LastUsedAt: method.LastUsedAt,
	}
	switch method.Kind {
	case "passkey":
		out.Kind = common.Passkey
		backupEligible := method.BackupEligible
		backupState := method.BackupState
		out.BackupEligible = &backupEligible
		out.BackupState = &backupState
	case "oidc", "oauth2":
		out.Kind = common.Oidc
		if method.Kind == "oauth2" {
			out.Kind = common.Oauth2
		}
		if method.Issuer != "" {
			issuer := method.Issuer
			out.Issuer = &issuer
		}
	}
	return out
}

func (a *accountHandler) ListAuthMethods(ctx context.Context, _ accountapi.ListAuthMethodsRequestObject) (accountapi.ListAuthMethodsResponseObject, error) {
	principal, ok := PrincipalFromContext(ctx)
	if !ok {
		return accountapi.ListAuthMethods401JSONResponse{
			UnauthenticatedJSONResponse: common.UnauthenticatedJSONResponse{
				Error: "invalid_token", ErrorDescription: errorResponse("missing principal"),
			},
		}, nil
	}
	methods, err := a.store.ListAuthMethods(ctx, principal.AccountID)
	if err != nil {
		return nil, err
	}
	out := make([]common.AuthMethod, 0, len(methods))
	for _, method := range methods {
		out = append(out, accountAuthMethod(method))
	}
	return accountapi.ListAuthMethods200JSONResponse{AuthMethods: out}, nil
}

func (a *accountHandler) DeleteAuthMethod(ctx context.Context, request accountapi.DeleteAuthMethodRequestObject) (accountapi.DeleteAuthMethodResponseObject, error) {
	principal, ok := PrincipalFromContext(ctx)
	if !ok {
		return accountapi.DeleteAuthMethod401JSONResponse{
			UnauthenticatedJSONResponse: common.UnauthenticatedJSONResponse{
				Error: "invalid_token", ErrorDescription: errorResponse("missing principal"),
			},
		}, nil
	}
	err := a.store.DeleteAuthMethod(ctx, principal.AccountID, request.Id)
	switch {
	case err == nil:
		return accountapi.DeleteAuthMethod204Response{}, nil
	case errors.Is(err, store.ErrNotFound):
		return accountapi.DeleteAuthMethod404JSONResponse{
			NotFoundJSONResponse: common.NotFoundJSONResponse{
				Error: "not_found", ErrorDescription: errorResponse("auth method not found"),
			},
		}, nil
	case errors.Is(err, store.ErrLastAuthMethod):
		return accountapi.DeleteAuthMethod409JSONResponse{
			ConflictJSONResponse: common.ConflictJSONResponse{
				Error:            "last_auth_method",
				ErrorDescription: errorResponse("cannot remove the last auth method"),
			},
		}, nil
	default:
		return nil, err
	}
}

func (a *accountHandler) LogoutAccount(ctx context.Context, _ accountapi.LogoutAccountRequestObject) (accountapi.LogoutAccountResponseObject, error) {
	principal, ok := PrincipalFromContext(ctx)
	if !ok {
		return accountapi.LogoutAccount401JSONResponse{
			UnauthenticatedJSONResponse: common.UnauthenticatedJSONResponse{
				Error: "invalid_token", ErrorDescription: errorResponse("missing principal"),
			},
		}, nil
	}
	if err := a.store.RevokeRefreshFamily(ctx, principal.FamilyID, a.now().UnixMilli()); err != nil {
		return nil, err
	}
	return accountapi.LogoutAccount204Response{}, nil
}

func (a *accountHandler) DeleteAccountSessions(ctx context.Context, _ accountapi.DeleteAccountSessionsRequestObject) (accountapi.DeleteAccountSessionsResponseObject, error) {
	principal, ok := PrincipalFromContext(ctx)
	if !ok {
		return accountapi.DeleteAccountSessions401JSONResponse{
			UnauthenticatedJSONResponse: common.UnauthenticatedJSONResponse{
				Error: "invalid_token", ErrorDescription: errorResponse("missing principal"),
			},
		}, nil
	}
	if err := a.store.RevokeAccountRefreshFamilies(ctx, principal.AccountID, a.now().UnixMilli()); err != nil {
		return nil, err
	}
	return accountapi.DeleteAccountSessions204Response{}, nil
}

func (a *accountHandler) BeginLinkPasskey(ctx context.Context, _ accountapi.BeginLinkPasskeyRequestObject) (accountapi.BeginLinkPasskeyResponseObject, error) {
	principal, ok := PrincipalFromContext(ctx)
	if !ok {
		return accountapi.BeginLinkPasskey401JSONResponse{
			UnauthenticatedJSONResponse: common.UnauthenticatedJSONResponse{
				Error: "invalid_token", ErrorDescription: errorResponse("missing principal"),
			},
		}, nil
	}
	if a.passkeys == nil {
		return accountapi.BeginLinkPasskey501JSONResponse{
			NotConfiguredJSONResponse: common.NotConfiguredJSONResponse{
				Error: "not_configured", ErrorDescription: errorResponse("passkey login is not configured"),
			},
		}, nil
	}
	ceremonyID, options, err := a.passkeys.beginLink(ctx, principal.AccountID)
	if err != nil {
		return accountapi.BeginLinkPasskey500JSONResponse{
			InternalErrorJSONResponse: common.InternalErrorJSONResponse{
				Error: "server_error", ErrorDescription: errorResponse("begin passkey linking failed"),
			},
		}, nil
	}
	raw, err := json.Marshal(options)
	if err != nil {
		return nil, err
	}
	var registerOptions map[string]any
	if err := json.Unmarshal(raw, &registerOptions); err != nil {
		return nil, err
	}
	return accountapi.BeginLinkPasskey200JSONResponse{
		CeremonyId: ceremonyID.String(), RegisterOptions: registerOptions,
	}, nil
}

func (a *accountHandler) BeginLinkOidc(ctx context.Context, request accountapi.BeginLinkOidcRequestObject) (accountapi.BeginLinkOidcResponseObject, error) {
	principal, ok := PrincipalFromContext(ctx)
	if !ok {
		return accountapi.BeginLinkOidc401JSONResponse{
			UnauthenticatedJSONResponse: common.UnauthenticatedJSONResponse{
				Error: "invalid_token", ErrorDescription: errorResponse("missing principal"),
			},
		}, nil
	}
	if a.oidc == nil {
		return accountapi.BeginLinkOidc501JSONResponse{
			NotConfiguredJSONResponse: common.NotConfiguredJSONResponse{
				Error: "not_configured", ErrorDescription: errorResponse("OIDC login is not configured"),
			},
		}, nil
	}
	if request.Body == nil {
		return accountapi.BeginLinkOidc400JSONResponse{
			BadRequestJSONResponse: common.BadRequestJSONResponse{
				Error: "invalid_request", ErrorDescription: errorResponse("provider and redirect_uri required"),
			},
		}, nil
	}
	authorizeURL, err := a.oidc.beginLink(ctx, principal.AccountID, request.Body.Provider, request.Body.RedirectUri)
	if err != nil {
		var apiErr *httpx.APIError
		if errors.As(err, &apiErr) {
			switch apiErr.Status {
			case http.StatusBadRequest:
				return accountapi.BeginLinkOidc400JSONResponse{
					BadRequestJSONResponse: common.BadRequestJSONResponse{
						Error: apiErr.Code, ErrorDescription: errorResponse(apiErr.Desc),
					},
				}, nil
			case http.StatusConflict:
				return accountapi.BeginLinkOidc409JSONResponse{
					ConflictJSONResponse: common.ConflictJSONResponse{
						Error: apiErr.Code, ErrorDescription: errorResponse(apiErr.Desc),
					},
				}, nil
			}
		}
		return accountapi.BeginLinkOidc500JSONResponse{
			InternalErrorJSONResponse: common.InternalErrorJSONResponse{
				Error: "server_error", ErrorDescription: errorResponse("failed to start OIDC linking"),
			},
		}, nil
	}
	return accountapi.BeginLinkOidc200JSONResponse{AuthorizeUrl: authorizeURL}, nil
}

func (a *accountHandler) FinishLinkOidc(ctx context.Context, request accountapi.FinishLinkOidcRequestObject) (accountapi.FinishLinkOidcResponseObject, error) {
	principal, ok := PrincipalFromContext(ctx)
	if !ok {
		return accountapi.FinishLinkOidc401JSONResponse{
			UnauthenticatedJSONResponse: common.UnauthenticatedJSONResponse{
				Error: "invalid_token", ErrorDescription: errorResponse("missing principal"),
			},
		}, nil
	}
	if a.oidc == nil {
		return accountapi.FinishLinkOidc501JSONResponse{
			NotConfiguredJSONResponse: common.NotConfiguredJSONResponse{
				Error: "not_configured", ErrorDescription: errorResponse("OIDC login is not configured"),
			},
		}, nil
	}
	if request.Body == nil {
		return accountapi.FinishLinkOidc400JSONResponse{
			BadRequestJSONResponse: common.BadRequestJSONResponse{
				Error: "invalid_request", ErrorDescription: errorResponse("link_flow_id required"),
			},
		}, nil
	}
	methodID, err := uuid.NewV7()
	if err != nil {
		return nil, err
	}
	method, err := a.store.CompleteOIDCLinkAttempt(
		ctx,
		request.Body.LinkFlowId,
		principal.AccountID,
		methodID,
		a.now().UnixMilli(),
	)
	switch {
	case err == nil:
		return accountapi.FinishLinkOidc200JSONResponse(accountAuthMethod(method)), nil
	case errors.Is(err, store.ErrNotFound):
		return accountapi.FinishLinkOidc404JSONResponse{
			NotFoundJSONResponse: common.NotFoundJSONResponse{
				Error: "not_found", ErrorDescription: errorResponse("unknown or expired link request"),
			},
		}, nil
	case errors.Is(err, store.ErrConflict):
		return accountapi.FinishLinkOidc409JSONResponse{
			ConflictJSONResponse: common.ConflictJSONResponse{
				Error: "identity_conflict", ErrorDescription: errorResponse("identity is already linked"),
			},
		}, nil
	default:
		return nil, err
	}
}

func (a *accountHandler) FinishLinkPasskey(ctx context.Context, request accountapi.FinishLinkPasskeyRequestObject) (accountapi.FinishLinkPasskeyResponseObject, error) {
	principal, ok := PrincipalFromContext(ctx)
	if !ok {
		return accountapi.FinishLinkPasskey401JSONResponse{
			UnauthenticatedJSONResponse: common.UnauthenticatedJSONResponse{
				Error: "invalid_token", ErrorDescription: errorResponse("missing principal"),
			},
		}, nil
	}
	if a.passkeys == nil {
		return accountapi.FinishLinkPasskey501JSONResponse{
			NotConfiguredJSONResponse: common.NotConfiguredJSONResponse{
				Error: "not_configured", ErrorDescription: errorResponse("passkey login is not configured"),
			},
		}, nil
	}
	if request.Body == nil {
		return accountapi.FinishLinkPasskey400JSONResponse{
			BadRequestJSONResponse: common.BadRequestJSONResponse{
				Error: "invalid_request", ErrorDescription: errorResponse("passkey response required"),
			},
		}, nil
	}
	body, err := json.Marshal(*request.Body)
	if err != nil {
		return accountapi.FinishLinkPasskey400JSONResponse{
			BadRequestJSONResponse: common.BadRequestJSONResponse{
				Error: "invalid_request", ErrorDescription: errorResponse("malformed passkey response"),
			},
		}, nil
	}
	method, err := a.passkeys.finishLink(ctx, principal.AccountID, request.Params.CeremonyId, body)
	switch {
	case err == nil:
		return accountapi.FinishLinkPasskey200JSONResponse(accountAuthMethod(method)), nil
	case errors.Is(err, errPasskeyInvalid):
		return accountapi.FinishLinkPasskey400JSONResponse{
			BadRequestJSONResponse: common.BadRequestJSONResponse{
				Error: "invalid_request", ErrorDescription: errorResponse("unknown, expired, or invalid ceremony"),
			},
		}, nil
	case errors.Is(err, errPasskeyDenied):
		return accountapi.FinishLinkPasskey401JSONResponse{
			UnauthenticatedJSONResponse: common.UnauthenticatedJSONResponse{
				Error: "access_denied", ErrorDescription: errorResponse("registration failed"),
			},
		}, nil
	case errors.Is(err, store.ErrConflict):
		return accountapi.FinishLinkPasskey409JSONResponse{
			ConflictJSONResponse: common.ConflictJSONResponse{
				Error: "auth_method_exists", ErrorDescription: errorResponse("passkey is already linked"),
			},
		}, nil
	default:
		return nil, err
	}
}
