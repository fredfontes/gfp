# PFM - Personal Finance Manager

Personal Finance Manager: lê faturas de cartão de crédito e categoriza os gastos.

Tudo roda no navegador: nenhum arquivo é enviado a servidor. Os dados ficam no IndexedDB do próprio aparelho.

- App estático (GitHub Pages), instalável como PWA
- Material 3 (Material Web via esm.run)
- Detecção automática do tipo de arquivo e do banco
- Versão atual: 0.18

## Suporte por banco

Legenda: **Funcional** = validado com fatura real, soma confere com o total; **Pronto, não validado** = parser escrito, mas ainda sem arquivo real para testar; **Planejado** = ainda não começou.

| Banco | Formato | Status |
| --- | --- | --- |
| Nubank | PDF | Funcional |
| Nubank | CSV | Pronto, não validado com CSV real |
| C6 Bank | PDF | Funcional |
| C6 Bank | CSV | Pronto, não validado (data e decimal do CSV real não confirmados) |
| Bradesco (Bradescard/Amazon) | PDF | Funcional |
| Bradesco (Amex e outros cartões) | PDF | Funcional |
| RecargaPay | PDF | Funcional |
| Mercado Pago | PDF (fatura detalhada) | Funcional |
| Mercado Pago | PDF (só boleto) | Sem lançamentos: o app avisa e pede a fatura detalhada |
| Itaú | PDF (texto, gerado no app) e PDF imagem (e-mail, via OCR) | Funcional; no OCR a data de alguns lançamentos pode ficar aproximada (a tela avisa) e a conferência do total sinaliza diferenças. Valor com um dígito perdido pelo OCR é completado quando o total da fatura fecha a conta. Também funciona com o PDF salvo por "Imprimir" no Android (vira imagem) |
| Santander | PDF imagem (via OCR) | Funcional (OCR por colunas; conferido com o total da fatura); o reconhecimento tolera OCR ruim, como em PDF salvo por "Imprimir" |
| Banco do Brasil (Ourocard) | PDF | Funcional |
| Caixa | PDF | Funcional |
| Inter | PDF (imagem, via OCR) | Parser validado com fatura real (soma confere) usando OCR no computador; a leitura por OCR dentro do navegador (tesseract.js) ainda **não foi testada**. O PDF do Inter é só imagem; na primeira vez o app baixa o leitor de OCR (alguns MB, precisa de internet). Se o OCR errar uma linha, a soma não bate e o app avisa |
| Itaú, Banco do Brasil, Caixa, Inter, Santander | CSV / OFX | Planejado |
| PicPay | PDF / CSV | Planejado |

**Ao criar um parser novo, atualize esta tabela.**

Cada parser PDF confere a soma dos lançamentos com o total declarado na fatura e o app avisa se divergir.
Datas sem ano são resolvidas pelo fechamento/vencimento; em compra parcelada a fatura mostra a data
da compra original, então o ano é inferido recuando (parcela - 1) meses.

## Rodar localmente

```
python3 -m http.server 8000
```

Abra http://localhost:8000 (service worker exige localhost ou HTTPS).

## Versionamento

Tudo na branch `main`. A cada subida: commit, ajuste de `VERSION` em `sw.js` e `README.md`, e uma branch de backup `backup/0.XX` (sem o "v"), criada a partir da `main`.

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

## PDF com senha e leitura demorada (0.08)

- Se o PDF tiver senha, o app abre uma janela pedindo a senha. Ela é usada só para abrir aquele arquivo, fica apenas na memória e nunca é salva. Senha errada reabre a janela com aviso; cancelar pula o arquivo.
- Enquanto o app lê (principalmente o OCR do Inter), a linha de status mostra uma ampulheta animada.

## Editar cobranças (0.10)

Clique numa linha de lançamento para selecioná-la; aparece um lápis ao lado do valor. No modal você muda o
nome/apelido, a categoria (lista com as existentes; digitando uma nova aparece o **+** para criá-la) e o ícone.
O nome original da fatura nunca é alterado: a edição fica guardada à parte e vale para toda fatura futura com o
mesmo nome. As edições entram no backup (versão 3). `data/defaults.json` traz edições padrão do projeto
(as suas prevalecem). Não coloque ali dados pessoais: o repositório é público.

## Marca e fonte

A barra de título mostra o ícone do app (celular) ou ícone + "PFM" (computador). O nome usa Poppins Bold (Google Fonts, licença OFL), guardada em `fonts/` para funcionar sem internet.
