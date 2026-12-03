# GFP

Gestor financeiro pessoal que lê faturas de cartão de crédito e categoriza os gastos. Nome provisório.

Tudo roda no navegador: nenhum arquivo é enviado a servidor. Os dados ficam no IndexedDB do próprio aparelho.

- App estático (GitHub Pages), instalável como PWA
- Material 3 (Material Web via esm.run)
- Detecção automática do tipo de arquivo e do banco
- Versão atual: 0.01

## Suporte atual

| Banco | Formato | Status |
| --- | --- | --- |
| Nubank | CSV | parser pronto (validar com arquivo real) |
| Demais bancos | PDF/CSV/OFX | a fazer |

PDF ainda não é lido: o app reconhece o arquivo e avisa.

## Rodar localmente

```
python3 -m http.server 8000
```

Abra http://localhost:8000 (service worker exige localhost ou HTTPS).

## Versionamento

Tudo na branch `main`. A cada subida: commit, tag `vX.YY` e ajuste de `VERSION` em `sw.js`.

## Dados de teste

Em `tests/`: fatura do Itaú 100% sintética (texto) e CSV de exemplo no formato Nubank. Nenhum dado real.
