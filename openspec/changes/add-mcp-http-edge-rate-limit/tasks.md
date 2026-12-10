# Tasks

- [x] 1. Specify MCP HTTP edge rate-limit behavior (defaults, precedence, disable, response semantics, multi-instance boundary, proxy/IP trust, non-goals)
- [x] 2. Implement validated rate-limit configuration resolution with exact precedence and fail-closed startup
- [x] 3. Implement fixed-window per-IP limiter with IPv4/IPv4-mapped/IPv6-/56 key normalization, `unknown` bucket, bounded memory, injectable clock
- [x] 4. Implement 429 response through the existing early-admission connection-close seam with `Retry-After` and `RateLimit-*` headers, wired before auth in the `/mcp` pipeline
- [x] 5. Implement explicit trusted-proxy opt-in with safe XFF parsing and fallback
- [x] 6. Wire CLI flag, environment variable, and embedded server options; update usage/help
- [x] 7. Add regression tests for resolution, cap/cap+1, window reset, control-plane exclusion, pre-auth 429, connection close, IP key normalization, trusted proxy
- [x] 8. Update deployment, security, README, env example, and compose documentation truthfully
- [x] 9. Run focused tests, typecheck, lint, format, and OpenSpec validation
