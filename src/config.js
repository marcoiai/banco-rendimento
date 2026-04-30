const DEFAULT_PORT = 3000;
const DEFAULT_TIMEOUT_MS = 15000;

function parseNumber(value, fallback) {
  if (!value) {
    return fallback;
  }

  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function trimTrailingSlash(value) {
  return value.replace(/\/+$/, "");
}

function normalizeRoute(value, fallback) {
  const route = value || fallback;
  return route.startsWith("/") ? route : `/${route}`;
}

function loadConfig(env = process.env) {
  const authMode = env.RENDIMENTO_AUTH_MODE || "client_credentials_basic";

  return {
    env: env.NODE_ENV || "development",
    port: parseNumber(env.PORT, DEFAULT_PORT),
    requestTimeoutMs: parseNumber(
      env.RENDIMENTO_TIMEOUT_MS,
      DEFAULT_TIMEOUT_MS,
    ),
    allowUnsafeProxy: env.ALLOW_UNSAFE_PROXY === "true",
    baseUrl: env.RENDIMENTO_BASE_URL
      ? trimTrailingSlash(env.RENDIMENTO_BASE_URL)
      : "",
    auth: {
      mode: authMode,
      tokenUrl: normalizeRoute(
        env.RENDIMENTO_TOKEN_URL,
        "/oauth/token",
      ),
      clientId: env.RENDIMENTO_CLIENT_ID || "",
      clientSecret: env.RENDIMENTO_CLIENT_SECRET || "",
      scope: env.RENDIMENTO_SCOPE || "",
      audience: env.RENDIMENTO_AUDIENCE || "",
      accessToken: env.RENDIMENTO_ACCESS_TOKEN || "",
    },
    routes: {
      balance: normalizeRoute(
        env.RENDIMENTO_BALANCE_PATH,
        "/contas/saldo",
      ),
      statement: normalizeRoute(
        env.RENDIMENTO_STATEMENT_PATH,
        "/contas/extrato",
      ),
      pix: normalizeRoute(env.RENDIMENTO_PIX_PATH, "/pix"),
      transfers: normalizeRoute(
        env.RENDIMENTO_TRANSFERS_PATH,
        "/transferencias",
      ),
      payments: normalizeRoute(
        env.RENDIMENTO_PAYMENTS_PATH,
        "/pagamentos",
      ),
      boletos: normalizeRoute(
        env.RENDIMENTO_BOLETOS_PATH,
        "/boletos",
      ),
    },
  };
}

function isConfigured(config) {
  if (!config.baseUrl) {
    return false;
  }

  if (config.auth.mode === "static_bearer") {
    return Boolean(config.auth.accessToken);
  }

  if (config.auth.mode === "none") {
    return true;
  }

  return Boolean(config.auth.clientId && config.auth.clientSecret);
}

module.exports = {
  loadConfig,
  isConfigured,
};
