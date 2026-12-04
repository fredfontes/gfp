export const CATEGORIES = [
  { id: 'streaming',   name: 'Streaming',          icon: 'movie',            color: '#e8710a' },
  { id: 'musica',      name: 'Música e áudio',     icon: 'library_music',    color: '#9334e6' },
  { id: 'assinaturas', name: 'Assinaturas e apps', icon: 'subscriptions',    color: '#1a73e8' },
  { id: 'alimentacao', name: 'Alimentação',        icon: 'restaurant',       color: '#d93025' },
  { id: 'mercado',     name: 'Supermercado',       icon: 'shopping_cart',    color: '#1e8e3e' },
  { id: 'transporte',  name: 'Transporte',         icon: 'directions_car',   color: '#129eaf' },
  { id: 'saude',       name: 'Saúde',              icon: 'favorite',         color: '#e52592' },
  { id: 'educacao',    name: 'Educação',           icon: 'school',           color: '#5f6368' },
  { id: 'lazer',       name: 'Lazer',              icon: 'sports_esports',   color: '#f9ab00' },
  { id: 'compras',     name: 'Compras',            icon: 'shopping_bag',     color: '#a142f4' },
  { id: 'viagem',      name: 'Viagem',             icon: 'flight',           color: '#007b83' },
  { id: 'casa',        name: 'Casa e contas',      icon: 'home',             color: '#795548' },
  { id: 'taxas',       name: 'Taxas e juros',      icon: 'receipt_long',     color: '#b31412' },
  { id: 'outros',      name: 'Outros',             icon: 'category',         color: '#80868b' },
];

// A ordem importa: a primeira regra que casar vence. Mais específicas primeiro.
export const RULES = [
  // Streaming de vídeo
  { re: /NETFLIX/i,                                   cat: 'streaming', label: 'Netflix' },
  { re: /AMAZON\s*PRIME|PRIMEVIDEO|PRIME\s*VIDEO/i,   cat: 'streaming', label: 'Amazon Prime' },
  { re: /DISNEY\s*PLUS|DISNEY\+|DISNEYPLUS/i,         cat: 'streaming', label: 'Disney+' },
  { re: /HBO\s*MAX|\bMAX\b\s*STREAM|WARNER.*MAX/i,    cat: 'streaming', label: 'Max' },
  { re: /APPLE\s*TV|APPLE\.COM\/BILL.*TV/i,           cat: 'streaming', label: 'Apple TV+' },
  { re: /GLOBOPLAY|GLOBO\s*PLAY/i,                    cat: 'streaming', label: 'Globoplay' },
  { re: /PARAMOUNT/i,                                 cat: 'streaming', label: 'Paramount+' },
  { re: /CRUNCHYROLL/i,                               cat: 'streaming', label: 'Crunchyroll' },
  { re: /YOUTUBE\s*(PREMIUM|MUSIC)|GOOGLE\s*YOUTUBE/i, cat: 'streaming', label: 'YouTube Premium' },
  { re: /TELECINE|STAR\s*PLUS|MUBI|CLARO\s*TV|\bDGO\b/i, cat: 'streaming', label: 'Outros streamings' },
  // Música e áudio
  { re: /SPOTIFY/i,                                   cat: 'musica', label: 'Spotify' },
  { re: /DEEZER|TIDAL|AMAZON\s*MUSIC/i,               cat: 'musica', label: 'Música' },
  { re: /AUDIBLE|STORYTEL/i,                          cat: 'musica', label: 'Audiolivros' },
  // Assinaturas e apps
  { re: /ICLOUD|APPLE\.COM\/BILL|APPLE\s*SERVICES/i,  cat: 'assinaturas', label: 'Apple' },
  { re: /GOOGLE\s*(ONE|STORAGE|PLAY)/i,               cat: 'assinaturas', label: 'Google' },
  { re: /MICROSOFT|OFFICE\s*365|XBOX/i,               cat: 'assinaturas', label: 'Microsoft' },
  { re: /MELI\s*MAIS|MELI\+/i,                      cat: 'assinaturas', label: 'Meli+' },
  { re: /CHATGPT|OPENAI|ANTHROPIC|CLAUDE\.AI|\bMANUS\b/i, cat: 'assinaturas', label: 'IA' },
  { re: /ADOBE|CANVA|NOTION|DROPBOX|GITHUB|GOOGLE\s*CLOUD|\bWIX\b/i, cat: 'assinaturas', label: 'Software' },
  { re: /SMARTFIT|BIO\s*RITMO|GYMPASS|WELLHUB|PILATES|RD\s*SAUDE|INTEGRALMEDICA/i, cat: 'saude', label: 'Academia e saúde' },
  // Lazer
  { re: /STEAM|\bGOG\b|PLAYSTATION|NINTENDO|EPIC\s*GAMES/i, cat: 'lazer', label: 'Games' },
  // Alimentação
  { re: /IFOOD|IFD[*+ ]|RAPPI|UBER\s*EATS|99\s*FOOD|KEETA|Z[EÉ]\s*DELIVERY/i, cat: 'alimentacao', label: 'Delivery' },
  { re: /MCDONALD|BURGER\s*KING|SUBWAY|OUTBACK|STARBUCKS|PADARIA|RESTAURANTE|LANCHON|PIZZARIA|CAFETERIA|\bCAFE\b/i, cat: 'alimentacao', label: 'Restaurantes' },
  // Compras online (antes de supermercado, para MERCADOLIVRE não cair em "MERCADO")
  { re: /AMAZON(?!\s*PRIME)|MERCADO\s*LIVRE|MERCADOLIVRE|SHOPEE|ALIEXPRESS|MAGALU|MAGAZINE|SHEIN|AMERICANAS|RENNER|ZARA|C&A/i, cat: 'compras', label: 'Compras online e lojas' },
  // Supermercado
  { re: /CARREFOUR|PAO\s*DE\s*ACUCAR|ASSAI|ATACADAO|\bEXTRA\b|SUPERMERC|\bMERCADO\b|GUANABARA|ZONA\s*SUL|\bSHOPPER\b/i, cat: 'mercado', label: 'Supermercado' },
  // Transporte
  { re: /UBER(?!\s*EATS)|99\s*(POP|TAXI)|99APP|CABIFY|POSTO|SHELL|IPIRANGA|PETROBRAS|SEM\s*PARAR|CONECTCAR|ESTACIONAMENTO/i, cat: 'transporte', label: 'Transporte' },
  // Saúde
  { re: /DROGARIA|DROGASIL|\bRAIA\b|PACHECO|PAGUE\s*MENOS|FARMACIA|HOSPITAL|CLINICA|LABORATORIO|UNIMED/i, cat: 'saude', label: 'Saúde' },
  // Viagem
  { re: /LATAM|GOL\s*LINHAS|AZUL\s*LINHAS|BOOKING|AIRBNB|DECOLAR|HOTEL|\bCVC\b/i, cat: 'viagem', label: 'Viagem' },
  // Taxas
  { re: /ANUIDADE|\bIOF\b|JUROS|MULTA|ENCARGOS|TARIFA/i, cat: 'taxas', label: 'Taxas' },
  // Compras pelo Mercado Pago ('MP *LOJA'): genérico, por isso fica depois das regras específicas
  { re: /^MP\s*\*/i, cat: 'compras', label: 'Mercado Pago' },
  // Casa e contas
  { re: /ENEL|\bLIGHT\b|CEMIG|SABESP|COMGAS|\bVIVO\b|\bCLARO\b|\bTIM\b|OI\s*FIBRA|CONDOMINIO|ALUGUEL/i, cat: 'casa', label: 'Contas' },
];

export function categorize(desc, userRules = []) {
  // Regras do usuário (correções manuais) têm prioridade
  for (const r of userRules) {
    if (desc.toUpperCase().includes(r.match.toUpperCase())) return { cat: r.cat, label: r.match, user: true };
  }
  for (const r of RULES) {
    if (r.re.test(desc)) return { cat: r.cat, label: r.label };
  }
  return { cat: 'outros', label: null };
}

// Detecta assinaturas pela recorrência: mesma descrição, valor parecido, em 3+ meses distintos.
export function detectSubscriptions(rows) {
  const groups = new Map();
  for (const r of rows) {
    if (r.amount <= 0 || r.installment) continue;
    const key = r.desc.toUpperCase().replace(/\d+/g, '').trim();
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(r);
  }
  const subs = [];
  for (const [, list] of groups) {
    const months = new Set(list.map(r => r.date.slice(0, 7)));
    if (months.size < 3) continue;
    const amts = list.map(r => r.amount);
    const avg = amts.reduce((a, b) => a + b, 0) / amts.length;
    const stable = amts.every(a => Math.abs(a - avg) / avg < 0.15);
    if (stable) subs.push({ name: list[0].desc, monthly: avg, months: months.size });
  }
  return subs.sort((a, b) => b.monthly - a.monthly);
}
