const express = require("express");
const { isConfigured } = require("./config");
const { AppError } = require("./errors");
const { RendimentoClient } = require("./rendimento-client");

function maskToken(token) {
  if (!token || token.length < 12) {
    return token || null;
  }

  return `${token.slice(0, 6)}...${token.slice(-4)}`;
}

function asyncHandler(handler) {
  return (request, response, next) => {
    Promise.resolve(handler(request, response, next)).catch(next);
  };
}

function createApp(options = {}) {
  const config = options.config;
  const client = options.client || new RendimentoClient(config);
  const now = options.now || (() => new Date().toISOString());
  const logger = options.logger || console;

  const app = express();

  app.use(express.json({ limit: "1mb" }));

  app.get("/health", (request, response) => {
    response.json({
      service: "banco-rendimento-api",
      timestamp: now(),
      environment: config.env,
      bancoRendimento: {
        configured: isConfigured(config),
        baseUrlConfigured: Boolean(config.baseUrl),
        authMode: config.auth.mode,
        routes: config.routes,
      },
    });
  });

  app.post(
    "/auth/token/refresh",
    asyncHandler(async (request, response) => {
      const token = await client.getAccessToken({ forceRefresh: true });

      response.json({
        ok: true,
        authMode: config.auth.mode,
        tokenType: token?.tokenType || null,
        expiresAt: token?.expiresAt
          ? new Date(token.expiresAt).toISOString()
          : null,
        tokenPreview: token?.accessToken
          ? maskToken(token.accessToken)
          : null,
      });
    }),
  );

  app.get(
    "/rendimento/saldo",
    asyncHandler(async (request, response) => {
      const result = await client.getBalance(request.query);
      response.status(result.status).json(result.data);
    }),
  );

  app.get(
    "/rendimento/extrato",
    asyncHandler(async (request, response) => {
      const result = await client.getStatement(request.query);
      response.status(result.status).json(result.data);
    }),
  );

  app.post(
    "/rendimento/pix",
    asyncHandler(async (request, response) => {
      const result = await client.createPixPayment(request.body);
      response.status(result.status).json(result.data);
    }),
  );

  app.post(
    "/rendimento/transferencias",
    asyncHandler(async (request, response) => {
      const result = await client.createTransfer(request.body);
      response.status(result.status).json(result.data);
    }),
  );

  app.post(
    "/rendimento/pagamentos",
    asyncHandler(async (request, response) => {
      const result = await client.createPayment(request.body);
      response.status(result.status).json(result.data);
    }),
  );

  app.post(
    "/rendimento/boletos",
    asyncHandler(async (request, response) => {
      const result = await client.createBoleto(request.body);
      response.status(result.status).json(result.data);
    }),
  );

  app.post(
    "/rendimento/request",
    asyncHandler(async (request, response) => {
      if (!config.allowUnsafeProxy) {
        throw new AppError(
          "A rota generica esta desabilitada. Defina ALLOW_UNSAFE_PROXY=true para habilitar.",
          {
            statusCode: 403,
            code: "unsafe_proxy_disabled",
          },
        );
      }

      const { method, path, query, body, headers } = request.body || {};
      if (!path) {
        throw new AppError("Informe o campo path para usar a rota generica.", {
          statusCode: 400,
          code: "missing_proxy_path",
        });
      }

      const result = await client.request({
        method,
        path,
        query,
        body,
        headers: {
          "Content-Type": "application/json",
          ...headers,
        },
      });

      response.status(result.status).json(result.data);
    }),
  );

  app.use((request, response) => {
    response.status(404).json({
      error: {
        code: "not_found",
        message: "Rota nao encontrada.",
      },
    });
  });

  app.use((error, request, response, next) => {
    if (response.headersSent) {
      next(error);
      return;
    }

    const statusCode = error.statusCode || 500;
    const code = error.code || "internal_error";
    const message = error.message || "Erro interno do servidor.";

    logger.error?.(
      `[${request.method} ${request.originalUrl}] ${code}: ${message}`,
      error.details || error.stack,
    );

    response.status(statusCode).json({
      error: {
        code,
        message,
        details: error.details,
      },
    });
  });

  return app;
}

module.exports = {
  createApp,
};
