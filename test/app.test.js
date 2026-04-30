const test = require("node:test");
const assert = require("node:assert/strict");

const { createApp } = require("../src/app");
const { loadConfig } = require("../src/config");
const { AppError } = require("../src/errors");
const { RendimentoClient } = require("../src/rendimento-client");

function createMockResponse(resolve) {
  return {
    statusCode: 200,
    body: undefined,
    headersSent: false,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      this.headersSent = true;
      resolve(this);
      return this;
    },
  };
}

function findRouteHandler(app, method, path) {
  const layer = app.router.stack.find(
    (entry) =>
      entry.route?.path === path && entry.route.methods[method.toLowerCase()],
  );

  if (!layer) {
    throw new Error(`Rota ${method} ${path} nao encontrada nos testes.`);
  }

  return layer.route.stack[0].handle;
}

function findErrorHandler(app) {
  const layer = app.router.stack.find(
    (entry) => !entry.route && entry.handle.length === 4,
  );

  if (!layer) {
    throw new Error("Middleware de erro nao encontrado nos testes.");
  }

  return layer.handle;
}

async function invokeRoute(app, options) {
  const {
    method = "GET",
    path,
    query = {},
    body = undefined,
    originalUrl = path,
  } = options;

  const handler = findRouteHandler(app, method, path);
  const errorHandler = findErrorHandler(app);

  return new Promise((resolve, reject) => {
    const request = {
      method,
      query,
      body,
      originalUrl,
    };
    const response = createMockResponse(resolve);

    const next = (error) => {
      if (!error) {
        resolve(response);
        return;
      }

      try {
        errorHandler(error, request, response, reject);
      } catch (handlerError) {
        reject(handlerError);
      }
    };

    try {
      handler(request, response, next);
    } catch (error) {
      next(error);
    }
  });
}

function createConfig(overrides = {}) {
  const config = loadConfig({
    NODE_ENV: "test",
    PORT: "0",
    RENDIMENTO_BASE_URL: "https://api.rendimento.test",
    RENDIMENTO_AUTH_MODE: "static_bearer",
    RENDIMENTO_ACCESS_TOKEN: "static-test-token",
  });

  return {
    ...config,
    ...overrides,
    auth: {
      ...config.auth,
      ...(overrides.auth || {}),
    },
    routes: {
      ...config.routes,
      ...(overrides.routes || {}),
    },
  };
}

test("GET /health retorna o estado da integracao", async () => {
  const app = createApp({
    config: createConfig(),
    client: {},
    now: () => "2026-04-30T12:00:00.000Z",
    logger: { error() {} },
  });

  const response = await invokeRoute(app, {
    method: "GET",
    path: "/health",
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.service, "banco-rendimento-api");
  assert.equal(response.body.timestamp, "2026-04-30T12:00:00.000Z");
  assert.equal(response.body.bancoRendimento.configured, true);
});

test("GET /rendimento/saldo encaminha query params ao cliente", async () => {
  const app = createApp({
    config: createConfig(),
    client: {
      async getBalance(query) {
        return {
          status: 200,
          data: {
            receivedQuery: query,
          },
        };
      },
    },
    logger: { error() {} },
  });

  const response = await invokeRoute(app, {
    method: "GET",
    path: "/rendimento/saldo",
    query: {
      agencia: "0001",
      conta: "12345",
    },
    originalUrl: "/rendimento/saldo?agencia=0001&conta=12345",
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body, {
    receivedQuery: {
      agencia: "0001",
      conta: "12345",
    },
  });
});

test("POST /auth/token/refresh mascara o token no retorno", async () => {
  const app = createApp({
    config: createConfig(),
    client: {
      async getAccessToken() {
        return {
          accessToken: "abc123456789token",
          tokenType: "Bearer",
          expiresAt: Date.parse("2026-05-01T00:00:00.000Z"),
        };
      },
    },
    logger: { error() {} },
  });

  const response = await invokeRoute(app, {
    method: "POST",
    path: "/auth/token/refresh",
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.tokenType, "Bearer");
  assert.equal(response.body.tokenPreview, "abc123...oken");
  assert.equal(response.body.expiresAt, "2026-05-01T00:00:00.000Z");
});

test("cliente usa token estatico e monta a URL corretamente", async () => {
  const requests = [];
  const client = new RendimentoClient(createConfig(), {
    async fetchImpl(url, options) {
      requests.push({
        url: url.toString(),
        options,
      });

      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    },
  });

  const response = await client.getStatement({
    dataInicial: "2026-04-01",
    dataFinal: "2026-04-30",
  });

  assert.equal(response.status, 200);
  assert.deepEqual(response.data, { ok: true });
  assert.equal(
    requests[0].url,
    "https://api.rendimento.test/contas/extrato?dataInicial=2026-04-01&dataFinal=2026-04-30",
  );
  assert.equal(
    requests[0].options.headers.Authorization,
    "Bearer static-test-token",
  );
});

test("rota generica retorna 403 quando desabilitada", async () => {
  const app = createApp({
    config: createConfig({ allowUnsafeProxy: false }),
    client: {},
    logger: { error() {} },
  });

  const response = await invokeRoute(app, {
    method: "POST",
    path: "/rendimento/request",
    body: { path: "/qualquer" },
  });

  assert.equal(response.statusCode, 403);
  assert.equal(response.body.error.code, "unsafe_proxy_disabled");
});

test("erros de aplicacao sao serializados corretamente", async () => {
  const app = createApp({
    config: createConfig(),
    client: {
      async createPayment() {
        throw new AppError("Payload invalido.", {
          statusCode: 422,
          code: "invalid_payment_payload",
          details: { field: "valor" },
        });
      },
    },
    logger: { error() {} },
  });

  const response = await invokeRoute(app, {
    method: "POST",
    path: "/rendimento/pagamentos",
    body: {},
  });

  assert.equal(response.statusCode, 422);
  assert.equal(response.body.error.code, "invalid_payment_payload");
  assert.deepEqual(response.body.error.details, { field: "valor" });
});
