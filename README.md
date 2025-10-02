# SalesOps Bridge (Internal)

A lightweight internal microservice that lets TaskMaster sales reps kick off common SalesOps actions (upgrade requests, trial extensions, temporary feature grants) with structured context from HubSpot and Slack. It’s separate from the TaskMaster product itself and intentionally narrow so it’s easy to integrate via Gram (OpenAPI) and safe to operate through Claude.

## Tool Name
SalesOps Bridge

## Purpose
Standardize and speed up sales-to-ops actions that don’t belong in HubSpot or Slack themselves. Sales reps can turn Slack signals and HubSpot context into consistent internal requests with clear audit trails, approvals, and status tracking.

## Why It’s Different From TaskMaster (the product)
- TaskMaster is the customer-facing SaaS. SalesOps Bridge is an internal-only utility.
- It exposes just the operational actions Sales/RevOps need (requests + status), not product features.
- It provides a minimal, stable API surface for MCP/Gram and human approvals.

## Key Features
- Upgrade request: Create a structured request for plan/seat changes with effective dates and reasons.
- Trial extension: Request a simple time-bound extension to unblock deals.
- Temporary feature grant: Provide controlled, expiring access to premium features.
- Human-in-the-loop approvals: Optional manager/SalesOps approval gates before write actions.
- Slack + HubSpot linking: Attach Slack thread URLs and HubSpot IDs for traceable context.
- Status tracking: Query a request by ID to check progress and outcomes.
- Audit trail: Who requested, who approved, when executed, and what changed.

## Typical Use Cases
- Expansion momentum: A manager marks a Slack message with ‼️ about adding 10 seats; the rep files an upgrade request referencing the thread and HubSpot record.
- Unblock evaluation: Customer requests a short premium trial; rep logs a 7‑day feature grant tied to the opportunity.
- Deal risk mitigation: Rep requests a small trial extension to keep buying group engaged while procurement finalizes.
- Clear handoffs: Claude posts a Slack summary with links to the HubSpot note and the internal request ID.

## Works Alongside HubSpot and Slack
- HubSpot: Use CRM IDs to anchor requests; Claude can add a note/task with a link to the created internal request.
- Slack: Include the source message/thread URL; Claude can post a confirmation summary and status updates.

## API Surface (for Gram/OpenAPI)
- `POST /upgrade-requests` — create an upgrade request (plan/seats/date/reason). Requires bearer token.
- `POST /trial-extensions` — create a trial extension (days/reason). Requires bearer token.
- `POST /feature-grants` — grant a time-limited feature (featureCode/expiresAt/reason). Requires bearer token.
- `GET /requests` — list all stored requests (no auth, persisted in SQLite).
- `GET /requests/{id}` — fetch request details and status. Requires bearer token.

See `openapi.yaml` for a minimal, Gram‑ready specification.

## Safety & Ops
- Default to propose-then-confirm flows in Claude; approvals required for write actions.
- Narrow scopes and clear input validation (IDs, dates, allowed features/plans).
- Idempotency recommended when calling from automations.

## Running Locally

Requirements: Node.js 18+, SQLite (bundled with `better-sqlite3`).

1. Create an `.env` file:

```
AUTH_TOKEN=dev-secret-token
PORT=3080
AUTO_COMPLETE=false
# Optional: DB_PATH=/absolute/path/to/salesops.db
```

2. Install and run:

```
npm install
npm start
```

3. Health check (no auth):

```
curl http://localhost:3080/health
```

4. Browser dashboard:

- Visit http://localhost:3080/ to explore persisted requests, grouped by status and type.

4. Example requests (with auth):

```
export AUTH="Authorization: Bearer dev-secret-token"
export BASE="http://localhost:3080"

# Create upgrade request
curl -s -X POST "$BASE/upgrade-requests" \
  -H "$AUTH" -H 'Content-Type: application/json' \
  -H 'X-Requester: rep@taskmaster.example' \
  -d '{
    "accountId":"acct_123",
    "hubspotId":"123456789",
    "slackThreadUrl":"https://workspace.slack.com/archives/C123/p1700000000000",
    "newPlan":"Pro",
    "seatDelta":10,
    "effectiveDate":"2025-10-01",
    "reason":"Expansion approved"
  }'

# Create trial extension
curl -s -X POST "$BASE/trial-extensions" \
  -H "$AUTH" -H 'Content-Type: application/json' \
  -H 'X-Requester: rep@taskmaster.example' \
  -d '{
    "accountId":"acct_123",
    "hubspotId":"123456789",
    "days":7,
    "reason":"Need more time for evaluation"
  }'

# Create feature grant
curl -s -X POST "$BASE/feature-grants" \
  -H "$AUTH" -H 'Content-Type: application/json' \
  -H 'X-Requester: rep@taskmaster.example' \
  -d '{
    "accountId":"acct_123",
    "featureCode":"PREMIUM_ANALYTICS",
    "expiresAt":"2025-10-08T00:00:00Z",
    "reason":"Unblock pilot"
  }'

# Get request by id (replace req_xxx)
curl -s -H "$AUTH" "$BASE/requests/req_xxx"
```

Notes:
- All data are stored in-memory for demo purposes. Replace with a DB for production.
- `AUTO_COMPLETE=true` will return newly created requests with `status: completed` to simplify demos.
