const { createApp } = require("./src/app");
const { loadConfig } = require("./src/config");

const config = loadConfig();
const app = createApp({ config });

app.listen(config.port, () => {
  console.log(
    `Banco Rendimento API rodando na porta ${config.port} (${config.env})`,
  );
});
