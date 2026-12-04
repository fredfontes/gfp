# GFP

Gestor financeiro pessoal que lê faturas de cartão de crédito e categoriza os gastos. Nome provisório.

Tudo roda no navegador: nenhum arquivo é enviado a servidor. Os dados ficam no IndexedDB do próprio aparelho.

- App estático (GitHub Pages), instalável como PWA
- Material 3 (Material Web via esm.run)
- Detecção automática do tipo de arquivo e do banco
- Versão atual: 0.03

## Suporte atual

| Banco | Formato | Status |
| --- | --- | --- |
| Nubank | PDF | testado com fatura real (soma confere com o total) |
| Nubank | CSV | parser pronto, não validado com CSV real |
| C6 Bank | PDF | testado com fatura real (soma confere com o total) |
| C6 Bank | CSV | parser pronto (cabeçalho documentado); data e decimal não validados |
| Bradesco (Bradescard/Amazon) | PDF | testado com fatura real |
| Bradesco (Amex e outros) | PDF | testado com fatura real |
| RecargaPay | PDF | testado com fatura real |
| Mercado Pago | PDF | o PDF testado era só o boleto (sem lançamentos): o app avisa; fatura detalhada ainda não vista |
| Itaú, Inter, Santander, BB, Caixa, PicPay | | a fazer |

Cada parser PDF confere a soma dos lançamentos com o total declarado na fatura e o app avisa se divergir.
Datas sem ano são resolvidas pelo fechamento/vencimento; em compra parcelada a fatura mostra a data
da compra original, então o ano é inferido recuando (parcela - 1) meses.

## Rodar localmente

```
python3 -m http.server 8000
```

Abra http://localhost:8000 (service worker exige localhost ou HTTPS).

## Versionamento

Tudo na branch `main`. A cada subida: commit, tag `vX.YY` e ajuste de `VERSION` em `sw.js`.

## Testes

```
node tests/run.mjs
```

## Dados de teste e privacidade

Em `tests/`: faturas 100% sintéticas (Itaú em texto, CSVs de exemplo e faturas em PDF montadas no próprio
`run.mjs`). **Nunca suba fatura real, nome, CPF, endereço ou final de cartão** neste repositório, nem em
comentários de código: use exemplos inventados.

## Faturas, categorias e logos (0.03)

- Cada fatura enviada vira uma pílula (banco · mês · valor) com ×, que remove a fatura e seus lançamentos. O total acumulado soma todas.
- Clique numa categoria para ver os lançamentos dela.
- Logos de empresas conhecidas ficam embutidos no app (nenhuma requisição externa, então nenhum servidor fica sabendo onde você compra). Marcas sem logo disponível usam uma sigla colorida; o restante usa o ícone da categoria.
- Origem dos desenhos: [Simple Icons](https://simpleicons.org) (CC0 1.0) via react-icons; Amazon, Xbox e Microsoft de [Font Awesome Free](https://fontawesome.com/license/free) (CC BY 4.0). Logos e nomes são marcas registradas de seus donos e servem apenas para identificar o estabelecimento.
