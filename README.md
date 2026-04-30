# Banco Rendimento API

API em Node.js/Express para integrar uma aplicacao com os servicos do Banco Rendimento.

## O que esta implementado

- `GET /health`
- `POST /auth/token/refresh`
- `GET /rendimento/saldo`
- `GET /rendimento/extrato`
- `POST /rendimento/pix`
- `POST /rendimento/transferencias`
- `POST /rendimento/pagamentos`
- `POST /rendimento/boletos`
- `POST /rendimento/request` quando `ALLOW_UNSAFE_PROXY=true`

## Como executar

1. Copie `.env.example` para um arquivo de ambiente do seu processo.
2. Ajuste `RENDIMENTO_BASE_URL`, modo de autenticacao e credenciais.
3. Inicie a API:

```bash
npm start
```

## Testes

```bash
npm test
```

## Observacoes

- Os caminhos do upstream do Banco Rendimento sao configuraveis por variavel de ambiente.
- A base suporta `client_credentials` com `Basic`, `client_credentials` no corpo, `Bearer` estatico e chamadas sem autenticacao.
- A rota generica existe para cenarios em que o contrato real do banco use caminhos diferentes dos padroes mapeados.
# banco-rendimento
