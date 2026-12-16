// Live Supabase Auth helpers for the API integration tests.
//
// These helpers create confirmed Supabase Auth users with the service-role key
// and sign them in through the application's own /api/auth/login route. The
// service-role key is read from the server environment and is never sent to the
// browser or written to output. The application code itself does not use it.

try {
  process.loadEnvFile(".env");
} catch {
  // .env is optional. Variables can come from the shell.
}

export const BASE_URL = (
  process.env.TEST_BASE_URL ??
  process.env.API_BASE_URL ??
  "http://localhost:3000"
).replace(/\/$/, "");

const SUPABASE_URL = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/$/, "");
const SERVICE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";

export const TEST_PASSWORD = "SpareAid123!";

function adminHeaders() {
  if (!SUPABASE_URL || !SERVICE_KEY) {
    throw new Error(
      "Live auth tests need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in .env (or the environment).",
    );
  }
  return {
    apikey: SERVICE_KEY,
    Authorization: `Bearer ${SERVICE_KEY}`,
    "content-type": "application/json",
  };
}

/** Create a confirmed Supabase Auth user through the admin API. */
export async function createAuthUser({ email, password = TEST_PASSWORD, name }) {
  const response = await fetch(`${SUPABASE_URL}/auth/v1/admin/users`, {
    method: "POST",
    headers: adminHeaders(),
    body: JSON.stringify({
      email: email.toLowerCase(),
      password,
      email_confirm: true,
      user_metadata: { name },
    }),
  });
  const body = await response.json().catch(() => null);
  if (!response.ok || !body?.id) {
    throw new Error(
      `Supabase admin create user failed: HTTP ${response.status} ${body?.msg ?? body?.message ?? ""}`.trim(),
    );
  }
  return body;
}

export async function deleteAuthUser(authUserId) {
  if (!authUserId || !SUPABASE_URL || !SERVICE_KEY) return;
  try {
    await fetch(`${SUPABASE_URL}/auth/v1/admin/users/${encodeURIComponent(authUserId)}`, {
      method: "DELETE",
      headers: adminHeaders(),
    });
  } catch {
    // Best-effort cleanup.
  }
}

/** Create a confirmed auth user, its Prisma profile and a signed-in API client. */
export async function createIdentity(
  db,
  { email, name, role = "ENGINEER", holderId = null, password = TEST_PASSWORD },
) {
  const authUser = await createAuthUser({ email, name, password });
  const user = await db.user.create({
    data: {
      authUserId: authUser.id,
      email: email.toLowerCase(),
      name,
      role,
      holderId,
    },
    select: { id: true, email: true, name: true, role: true, holderId: true },
  });

  const session = await signIn(email, password);
  if (session.status !== 200) {
    throw new Error(
      `Sign in failed for ${email}: HTTP ${session.status} ${session.text ?? ""}`,
    );
  }

  return {
    authUser,
    user,
    session,
    api: apiClient(session.cookie),
  };
}

function cookiesFrom(response) {
  const lines =
    typeof response.headers.getSetCookie === "function"
      ? response.headers.getSetCookie()
      : [];
  return lines
    .map((line) => line.split(";")[0])
    .filter(Boolean)
    .join("; ");
}

export async function signIn(email, password = TEST_PASSWORD) {
  const response = await fetch(`${BASE_URL}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: email.toLowerCase(), password }),
  });
  const text = await response.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = { raw: text };
  }
  return {
    status: response.status,
    body,
    text,
    cookie: cookiesFrom(response),
    setCookies: typeof response.headers.getSetCookie === "function" ? response.headers.getSetCookie() : [],
  };
}

/** A fetch wrapper that carries a session cookie and never follows redirects. */
export function apiClient(cookie = "") {
  return async function api(path, init = {}) {
    const headers = { ...(init.headers ?? {}) };
    if (init.body !== undefined && !headers["content-type"]) {
      headers["content-type"] = "application/json";
    }
    if (cookie && !headers.cookie) headers.cookie = cookie;

    const response = await fetch(`${BASE_URL}${path}`, {
      redirect: init.redirect ?? "manual",
      ...init,
      headers,
    });
    const text = await response.text();
    let body = null;
    try {
      body = text ? JSON.parse(text) : null;
    } catch {
      body = { raw: text };
    }
    return {
      status: response.status,
      body,
      text,
      headers: response.headers,
      location: response.headers.get("location"),
    };
  };
}

/** Delete all rows in dependency order, then the Supabase Auth users. */
export async function cleanupIdentities(db, state) {
  const entityIds = [
    ...state.auditEntityIds,
    ...state.holderIds,
    ...state.userIds,
    ...state.inventoryIds,
    ...state.requestIds,
  ];

  if (state.userIds.length > 0 || entityIds.length > 0) {
    await db.auditLog.deleteMany({
      where: {
        OR: [
          ...(entityIds.length > 0 ? [{ entityId: { in: entityIds } }] : []),
          ...(state.userIds.length > 0 ? [{ actorId: { in: state.userIds } }] : []),
        ],
      },
    });
  }
  if (state.requestIds.length > 0) {
    await db.reservation.deleteMany({ where: { requestId: { in: state.requestIds } } });
    await db.verificationRequest.deleteMany({ where: { requestId: { in: state.requestIds } } });
    await db.spareRequest.deleteMany({ where: { id: { in: state.requestIds } } });
  }
  if (state.holderIds.length > 0 || state.userIds.length > 0) {
    await db.inventoryImportBatch.deleteMany({
      where: {
        OR: [
          ...(state.holderIds.length > 0 ? [{ holderId: { in: state.holderIds } }] : []),
          ...(state.userIds.length > 0 ? [{ uploadedById: { in: state.userIds } }] : []),
        ],
      },
    });
  }
  if (state.inventoryIds.length > 0 || state.holderIds.length > 0) {
    await db.inventoryItem.deleteMany({
      where: {
        OR: [
          ...(state.inventoryIds.length > 0 ? [{ id: { in: state.inventoryIds } }] : []),
          ...(state.holderIds.length > 0 ? [{ holderId: { in: state.holderIds } }] : []),
        ],
      },
    });
  }
  if (state.userIds.length > 0) {
    await db.user.deleteMany({ where: { id: { in: state.userIds } } });
  }
  if (state.holderIds.length > 0) {
    await db.holder.deleteMany({ where: { id: { in: state.holderIds } } });
  }
  for (const authUserId of state.authUserIds) {
    await deleteAuthUser(authUserId);
  }
}
