# Atoom authenticated MCP transport — bounded first probe

Implements 2025-era Streamable HTTP initialize, notifications/initialized, version and session headers, JSON or SSE result reading, strict response IDs, bounded request count/size/deadlines, no redirects or automatic retries. Endpoint is fixed to the already discovered Atoom PROD MCP endpoint. Only four known read tools may be invoked, with fixed argument contracts. An unknown or write tool in discovery aborts. Project data calls require prior identity attestation by the reader; the composition must markAttested only after the reader constructor succeeds. No generic tool forwarding.

This is a narrow compatibility client, not a complete MCP SDK. It deliberately rejects pagination of tool discovery, server-initiated requests, asynchronous notifications in result streams, and unsupported protocol revisions. It locally closes the session and leaves remote session expiry to the server. Actual server version, schemas and tool argument support remain unverified. The existing reader must be wired to OAuth enrollment attestation and the server handler before deployment. No live token or actual business record is used in tests. No synchronization, write or OAuth registration has been performed.

Reference: https://modelcontextprotocol.io/specification/2025-11-25/basic/transports
