/** Contas dos painéis do Instagram (sem banco nem Meta: testáveis à parte). */

export type Sentiment = "positivo" | "neutro" | "negativo";
export const SENTIMENTS: Sentiment[] = ["positivo", "neutro", "negativo"];
export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];
export const toPeriod = (value: unknown): Period => (PERIODS.find((days) => String(days) === String(value)) ?? 30);

const DAY_MS = 24 * 60 * 60 * 1000;
/** Período atual e o anterior, de mesmo tamanho, terminando agora. */
export function windows(days: number, now = Date.now()) {
  const since = new Date(now - days * DAY_MS);
  return { since, previousSince: new Date(now - 2 * days * DAY_MS), until: new Date(now) };
}

/** Dia (de Brasília) de cada data, para as séries diárias. */
const dayKey = (date: Date) => new Date(date.getTime() - 3 * 60 * 60 * 1000).toISOString().slice(0, 10);

/** Série diária completa (dias sem nada entram com zero). */
export function dailySeries<T>(rows: T[], dateOf: (row: T) => Date, valueOf: (row: T) => number, days: number, now = Date.now()) {
  const totals = new Map<string, number>();
  for (const row of rows) totals.set(dayKey(dateOf(row)), (totals.get(dayKey(dateOf(row))) ?? 0) + valueOf(row));
  return Array.from({ length: days }, (_, index) => {
    const day = dayKey(new Date(now - (days - 1 - index) * DAY_MS));
    return { day, value: totals.get(day) ?? 0 };
  });
}

export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

const STOPWORDS = new Set(`a o as os um uma uns umas de do da dos das no na nos nas em por para pra pro pras pros com sem sob sobre que se sim nao não e é é ou mas mais menos muito muita muitos muitas pouco ja já tambem também so só ate até eu tu ele ela nos nós vos eles elas voce você vocês voces me te lhe nos meu minha meus minhas seu sua seus suas teu tua dele dela isso isto aquilo esse essa este esta esses essas estes estas aquele aquela ai aí la lá aqui ali como quando onde qual quais quem porque pq por que ter tem tenho tinha tá ta to tô ser sou foi era são sao estar estou esta está estão estao vai vou fica fico ficou fazer faz fiz pode posso bem bom boa tudo todo toda todos todas nada algo alguem alguém cada outro outra mesmo mesma agora hoje ainda entao então assim aqui kkk kkkk kkkkk rs rsrs hahaha haha vc vcs q tb tbm d n p pro né ne oi olá ola gente dia tarde noite obrigado obrigada`.split(/\s+/));

const EMOJI = /\p{Extended_Pictographic}/u;
const strip = (word: string) => word.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

/** Palavras que mais aparecem (sem as vazias da língua) e emojis mais usados. */
export function topTerms(texts: string[], limit = 20) {
  const words = new Map<string, { word: string; count: number }>();
  const emojis = new Map<string, number>();
  for (const text of texts) {
    for (const emoji of text.match(/\p{Extended_Pictographic}(\uFE0F|\u200D\p{Extended_Pictographic})*/gu) ?? []) emojis.set(emoji, (emojis.get(emoji) ?? 0) + 1);
    // Cada palavra conta uma vez por comentário: quem repete "lindo lindo lindo" não domina a lista.
    const seen = new Set<string>();
    for (const raw of text.toLowerCase().replace(/@[\w.]+/g, " ").split(/[^\p{L}\p{N}]+/u)) {
      const key = strip(raw);
      if (raw.length < 3 || /^\d+$/.test(raw) || EMOJI.test(raw) || STOPWORDS.has(raw) || STOPWORDS.has(key) || seen.has(key)) continue;
      seen.add(key);
      const current = words.get(key);
      words.set(key, { word: current?.word ?? raw, count: (current?.count ?? 0) + 1 });
    }
  }
  return {
    words: [...words.values()].sort((a, b) => b.count - a.count || a.word.localeCompare(b.word)).slice(0, limit),
    emojis: [...emojis].map(([emoji, count]) => ({ emoji, count })).sort((a, b) => b.count - a.count).slice(0, 8),
  };
}

/** Variação percentual; null quando não há base para comparar. */
export const change = (current: number | null, previous: number | null) => (current === null || previous === null || previous === 0 ? null : ((current - previous) / previous) * 100);
