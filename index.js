require("dotenv").config();

const { createApp } = require("./src/app");
const { loadConfig } = require("./src/config");

const config = loadConfig();
const app = createApp({ config });

app.listen(config.port, () => {
  const baseUrl = `http://localhost:${config.port}`;

  console.log(
    [
      `Banco Rendimento API rodando em ${baseUrl} (${config.env})`,
      `Health check: ${baseUrl}/health`,
    ].join("\n"),
  );
});
