const { AppError, RendimentoApiError } = require("./errors");

function joinUrl(baseUrl, routePath) {
  if (/^https?:\/\//i.test(routePath)) {
    return new URL(routePath);
  }

  const base = new URL(baseUrl);
  const normalizedBasePath = base.pathname.replace(/\/+$/, "");
  const normalizedRoutePath = routePath.replace(/^\/+/, "");
  const pathname = [normalizedBasePath, normalizedRoutePath]
    .filter(Boolean)
    .join("/");

  base.pathname = pathname.startsWith("/") ? pathname : `/${pathname}`;
  return base;
}

function appendQuery(url, query = {}) {
  const nextUrl = new URL(url.toString());

  for (const [key, value] of Object.entries(query)) {
    if (value === undefined || value === null || value === "") {
      continue;
    }

    if (Array.isArray(value)) {
      for (const entry of value) {
        nextUrl.searchParams.append(key, String(entry));
      }
      continue;
    }

    nextUrl.searchParams.set(key, String(value));
  }

  return nextUrl;
}

function encodeBasicAuth(clientId, clientSecret) {
  return Buffer.from(`${clientId}:${clientSecret}`).toString("base64");
}

function isJsonContentType(contentType) {
  return contentType.toLowerCase().includes("application/json");
}

class RendimentoClient {
  constructor(config, dependencies = {}) {
    this.config = config;
    this.fetchImpl = dependencies.fetchImpl || global.fetch;
    this.now = dependencies.now || (() => Date.now());
    this.cachedToken = null;
  }

  assertBaseConfiguration() {
    if (!this.config.baseUrl) {
      throw new AppError(
        "RENDIMENTO_BASE_URL nao foi configurada.",
        {
          statusCode: 500,
          code: "missing_rendimento_base_url",
        },
      );
    }
  }

  isTokenStillValid() {
    if (!this.cachedToken) {
      return false;
    }

    return this.cachedToken.expiresAt > this.now() + 60_000;
  }

  async getAccessToken(options = {}) {
    const { forceRefresh = false } = options;
    const { auth } = this.config;

    if (auth.mode === "none") {
      return null;
    }

    if (auth.mode === "static_bearer") {
      if (!auth.accessToken) {
        throw new AppError(
          "RENDIMENTO_ACCESS_TOKEN nao foi configurado.",
          {
            statusCode: 500,
            code: "missing_rendimento_access_token",
          },
        );
      }

      return {
        accessToken: auth.accessToken,
        tokenType: "Bearer",
        expiresAt: null,
      };
    }

    if (!forceRefresh && this.isTokenStillValid()) {
      return this.cachedToken;
    }

    if (!auth.clientId || !auth.clientSecret) {
      throw new AppError(
        "Credenciais do Banco Rendimento nao foram configuradas.",
        {
          statusCode: 500,
          code: "missing_rendimento_credentials",
        },
      );
    }

    const body = new URLSearchParams({ grant_type: "client_credentials" });
    if (auth.scope) {
      body.set("scope", auth.scope);
    }
    if (auth.audience) {
      body.set("audience", auth.audience);
    }

    const headers = {
      Accept: "application/json",
      "Content-Type": "application/x-www-form-urlencoded",
    };

    if (auth.mode === "client_credentials_basic") {
      headers.Authorization = `Basic ${encodeBasicAuth(
        auth.clientId,
        auth.clientSecret,
      )}`;
    } else if (auth.mode === "client_credentials_body") {
      body.set("client_id", auth.clientId);
      body.set("client_secret", auth.clientSecret);
    } else {
      throw new AppError(
        `Modo de autenticacao "${auth.mode}" nao suportado.`,
        {
          statusCode: 500,
          code: "unsupported_auth_mode",
        },
      );
    }

    const response = await this.fetchWithTimeout(auth.tokenUrl, {
      method: "POST",
      headers,
      body: body.toString(),
      requiresAuth: false,
    });

    const tokenPayload = response.data || {};
    if (!tokenPayload.access_token) {
      throw new RendimentoApiError(
        "Banco Rendimento nao retornou access_token.",
        {
          statusCode: 502,
          code: "invalid_token_response",
          details: tokenPayload,
        },
      );
    }

    const expiresInSeconds = Number(tokenPayload.expires_in || 300);
    const expiresAt = this.now() + expiresInSeconds * 1000;

    this.cachedToken = {
      accessToken: tokenPayload.access_token,
      tokenType: tokenPayload.token_type || "Bearer",
      expiresAt,
    };

    return this.cachedToken;
  }

  async fetchWithTimeout(path, options = {}) {
    this.assertBaseConfiguration();

    const controller = new AbortController();
    const timeout = setTimeout(
      () => controller.abort(),
      this.config.requestTimeoutMs,
    );

    try {
      const {
        method = "GET",
        headers = {},
        body,
        query,
        requiresAuth = true,
      } = options;

      const url = appendQuery(joinUrl(this.config.baseUrl, path), query);
      const nextHeaders = { Accept: "application/json", ...headers };

      if (requiresAuth) {
        const token = await this.getAccessToken();
        if (token) {
          nextHeaders.Authorization = `${token.tokenType} ${token.accessToken}`;
        }
      }

      const response = await this.fetchImpl(url, {
        method,
        headers: nextHeaders,
        body,
        signal: controller.signal,
      });

      const rawText = await response.text();
      const contentType = response.headers.get("content-type") || "";
      const parsedBody =
        rawText && isJsonContentType(contentType)
          ? JSON.parse(rawText)
          : rawText;

      if (!response.ok) {
        throw new RendimentoApiError(
          "Banco Rendimento respondeu com erro.",
          {
            statusCode: 502,
            upstreamStatus: response.status,
            upstreamBody: parsedBody,
            details: {
              method,
              path,
              status: response.status,
            },
          },
        );
      }

      return {
        status: response.status,
        headers: Object.fromEntries(response.headers.entries()),
        data: parsedBody,
      };
    } catch (error) {
      if (error instanceof RendimentoApiError || error instanceof AppError) {
        throw error;
      }

      if (error.name === "AbortError") {
        throw new RendimentoApiError(
          "Tempo limite ao chamar o Banco Rendimento.",
          {
            statusCode: 504,
            code: "rendimento_timeout",
            details: { timeoutMs: this.config.requestTimeoutMs },
          },
        );
      }

      throw new RendimentoApiError(
        "Falha de comunicacao com o Banco Rendimento.",
        {
          statusCode: 502,
          code: "rendimento_network_error",
          details: { reason: error.message },
        },
      );
    } finally {
      clearTimeout(timeout);
    }
  }

  async getBalance(query = {}) {
    return this.fetchWithTimeout(this.config.routes.balance, { query });
  }

  async getStatement(query = {}) {
    return this.fetchWithTimeout(this.config.routes.statement, { query });
  }

  async createPixPayment(payload) {
    return this.fetchWithTimeout(this.config.routes.pix, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  async createTransfer(payload) {
    return this.fetchWithTimeout(this.config.routes.transfers, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  async createPayment(payload) {
    return this.fetchWithTimeout(this.config.routes.payments, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  async createBoleto(payload) {
    return this.fetchWithTimeout(this.config.routes.boletos, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload || {}),
    });
  }

  async request(payload) {
    return this.fetchWithTimeout(payload.path, {
      method: payload.method || "GET",
      headers: payload.headers,
      body: payload.body ? JSON.stringify(payload.body) : undefined,
      query: payload.query,
    });
  }
}

module.exports = {
  RendimentoClient,
};
