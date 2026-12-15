# Atoom OAuth read-only integration — implementation boundary

Observed on the authorized diagnostic: protected-resource and authorization-server metadata returned HTTP 200; authorization code, refresh token, S256, unauthenticated token endpoint client method and registration endpoint advertised; client_credentials and client metadata document not advertised. No token has been obtained.

The shared module implements only the OAuth request/response contract. It does not perform network calls, registration, redirect, token exchange, refresh, or persistence. Strict metadata and response checks may require adaptation to the actual server. No scopes or privilege elevation are requested. OAuth authentication is not proof of read-only authorization; before reading any operational data, independently attest tenant, profile and exposed tools with the existing reader.

Next implementation gate: dedicated authenticated admin initiation endpoint and callback, fixed Canadian server execution, exact registered HTTPS redirect, encrypted token storage (never browser/localStorage), atomic single-use state consumption scoped to tenant/admin, serialized refresh rotation, safe logging, opt-in activation, test revocation/reconnect and complete mock integration before actual authorization. No production data sync or Atoom writes. Do not reuse Claude tokens or assume the existing Odoo credential is an OAuth access token.

DCR is a compatibility path offered by this server; no registration request has been sent. The authorization server may still reject the client or require administrator approval. Test the live flow only after the callback and storage controls are ready.
