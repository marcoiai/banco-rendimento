class AppError extends Error {
  constructor(message, options = {}) {
    super(message);
    this.name = "AppError";
    this.statusCode = options.statusCode || 500;
    this.code = options.code || "internal_error";
    this.details = options.details;
  }
}

class RendimentoApiError extends AppError {
  constructor(message, options = {}) {
    super(message, {
      statusCode: options.statusCode || 502,
      code: options.code || "rendimento_api_error",
      details: options.details,
    });

    this.name = "RendimentoApiError";
    this.upstreamStatus = options.upstreamStatus;
    this.upstreamBody = options.upstreamBody;
  }
}

module.exports = {
  AppError,
  RendimentoApiError,
};
