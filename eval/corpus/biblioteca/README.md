# Biblioteca Comunitária

Sistema de empréstimo de livros de uma biblioteca de bairro.

## O que o sistema faz

- registra empréstimos e devoluções;
- controla renovações e reservas;
- calcula a multa por atraso;
- busca livros no catálogo por título.

## Como executar

Instale as dependências com `npm install` e inicie com `npm start`.
O sistema roda no terminal.

## Organização do código

- `src/emprestimo.ts`: empréstimo, devolução e renovação;
- `src/multa.ts`: cálculo da multa por atraso;
- `src/reserva.ts`: fila de reservas;
- `src/leitor.ts`: cadastro e situação do leitor;
- `src/catalogo.ts`: busca no catálogo;
- `docs/regras.md`: regras de funcionamento da biblioteca.
