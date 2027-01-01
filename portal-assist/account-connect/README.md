# Connected Portals in Accounts - pilot setup

The existing Accounts page (invoices.html) now includes a responsive Connected
Portals section above billing. It uses the existing signed-in Supabase session
and membership guard. Only a user with a unique, enabled, unexpired separate
Portal Assist entitlement sees the section.

The endpoint supports a real setup-request record and cancellation. It cannot
collect a password, grant external access, connect to the portal, or return
a connected status. Requests expire after 24 hours. In-tend is explicitly
unavailable. No existing billing, Gold subscription or Stripe code is changed.

The feature is disabled unless PORTAL_ASSIST_CONNECTIONS_ENABLED=true. Apply
sql/portal_assist_generation.sql first, then sql/portal_assist_connections.sql
in a disposable development database and verify service-role-only access.
Provision the pilot entitlement by the existing verified member user UUID
and organisation UUID using a trusted administrative process. No client
sends those IDs to the connection endpoint. Do not enable for all Gold users.

Before live release, implement the supported authorised portal connection,
secure session isolation, revocation, and integration with the existing worker.
No provider login or session storage is implemented here. No SQL migrations or
Netlify configuration were applied during development. Backend and UI unit
tests mock the service and do not prove a real connection.

Run:
    node --test tests/portal-assist-connections.test.js tests/portal-connections-ui.test.js
