import { parseBRL } from '../normalize.js';

// O PDF que o Mercado Pago entrega como "fatura" pode ser só o BOLETO de pagamento: tem valor e
// vencimento, mas nenhum lançamento. Nesse caso não há o que categorizar, e o app avisa o usuário
// em vez de inventar dados. Nada do boleto (CPF, linha digitável, endereço) é guardado.
export default {
  bank: 'Mercado Pago',

  detect({ kind, text }) {
    if (kind !== 'pdf' || !/Mercado\s?Pago/i.test(text)) return 0;
    const isBoleto = /Linha Digit[áa]vel/i.test(text) && /Ficha de Compensa[çc][ãa]o/i.test(text);
    return isBoleto ? 0.9 : 0;
  },

  async parse({ text }) {
    const m = text.match(/(\d{2}\/\d{2}\/\d{4})\s+([\d.]+,\d{2})/);
    const resumo = m ? ` (R$ ${parseBRL(m[2]).toLocaleString('pt-BR', { minimumFractionDigits: 2 })}, vencimento ${m[1]})` : '';
    return {
      rows: [],
      notice: `Este PDF do Mercado Pago é só o boleto de pagamento da fatura${resumo}, sem a lista de compras. ` +
        'Baixe a fatura detalhada no app do Mercado Pago (Cartão de crédito > Fatura) e envie de novo.',
    };
  },
};
