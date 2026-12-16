export type Category = "forex" | "metals" | "energy" | "indices" | "crypto";

export type QuoteCcy = "USD" | "JPY" | "CHF" | "CAD" | "GBP";

export type SymbolSpec = {
  id: string;
  description: string;
  category: Category;
  digits: number;
  spreadPoints: number;
  contractSize: number;
  quote: QuoteCcy;
  basePrice: number;
  hourlyVol: number;
  defaultVolume: number;
};

export const SYMBOLS: SymbolSpec[] = [
  { id: "EURUSD", description: "Euro vs US Dollar", category: "forex", digits: 5, spreadPoints: 12, contractSize: 100_000, quote: "USD", basePrice: 1.0862, hourlyVol: 0.00075, defaultVolume: 0.1 },
  { id: "GBPUSD", description: "Great Britain Pound vs US Dollar", category: "forex", digits: 5, spreadPoints: 15, contractSize: 100_000, quote: "USD", basePrice: 1.2714, hourlyVol: 0.0009, defaultVolume: 0.1 },
  { id: "USDJPY", description: "US Dollar vs Japanese Yen", category: "forex", digits: 3, spreadPoints: 13, contractSize: 100_000, quote: "JPY", basePrice: 151.42, hourlyVol: 0.00085, defaultVolume: 0.1 },
  { id: "USDCHF", description: "US Dollar vs Swiss Franc", category: "forex", digits: 5, spreadPoints: 14, contractSize: 100_000, quote: "CHF", basePrice: 0.8824, hourlyVol: 0.0007, defaultVolume: 0.1 },
  { id: "AUDUSD", description: "Australian Dollar vs US Dollar", category: "forex", digits: 5, spreadPoints: 9, contractSize: 100_000, quote: "USD", basePrice: 0.658405, hourlyVol: 0.00085, defaultVolume: 0.1 },
  { id: "USDCAD", description: "US Dollar vs Canadian Dollar", category: "forex", digits: 5, spreadPoints: 16, contractSize: 100_000, quote: "CAD", basePrice: 1.3962, hourlyVol: 0.0007, defaultVolume: 0.1 },
  { id: "NZDUSD", description: "New Zealand Dollar vs US Dollar", category: "forex", digits: 5, spreadPoints: 16, contractSize: 100_000, quote: "USD", basePrice: 0.5974, hourlyVol: 0.0009, defaultVolume: 0.1 },
  { id: "EURGBP", description: "Euro vs Great Britain Pound", category: "forex", digits: 5, spreadPoints: 15, contractSize: 100_000, quote: "GBP", basePrice: 0.8542, hourlyVol: 0.00055, defaultVolume: 0.1 },
  { id: "EURJPY", description: "Euro vs Japanese Yen", category: "forex", digits: 3, spreadPoints: 18, contractSize: 100_000, quote: "JPY", basePrice: 164.48, hourlyVol: 0.0009, defaultVolume: 0.1 },
  { id: "GBPJPY", description: "Pound vs Japanese Yen", category: "forex", digits: 3, spreadPoints: 24, contractSize: 100_000, quote: "JPY", basePrice: 192.55, hourlyVol: 0.0011, defaultVolume: 0.1 },
  { id: "XAUUSD", description: "Gold vs US Dollar", category: "metals", digits: 2, spreadPoints: 25, contractSize: 100, quote: "USD", basePrice: 2386.4, hourlyVol: 0.0035, defaultVolume: 0.05 },
  { id: "XAGUSD", description: "Silver vs US Dollar", category: "metals", digits: 3, spreadPoints: 20, contractSize: 5_000, quote: "USD", basePrice: 28.42, hourlyVol: 0.0055, defaultVolume: 0.05 },
  { id: "USOIL", description: "WTI Crude Oil", category: "energy", digits: 2, spreadPoints: 3, contractSize: 100, quote: "USD", basePrice: 78.46, hourlyVol: 0.006, defaultVolume: 0.1 },
  { id: "US30", description: "Dow Jones Industrial Average", category: "indices", digits: 1, spreadPoints: 20, contractSize: 1, quote: "USD", basePrice: 41248.5, hourlyVol: 0.0014, defaultVolume: 1 },
  { id: "US500", description: "S&P 500", category: "indices", digits: 2, spreadPoints: 6, contractSize: 1, quote: "USD", basePrice: 5684.2, hourlyVol: 0.0012, defaultVolume: 1 },
  { id: "NAS100", description: "Nasdaq 100", category: "indices", digits: 2, spreadPoints: 15, contractSize: 1, quote: "USD", basePrice: 19872.5, hourlyVol: 0.0018, defaultVolume: 1 },
  { id: "GER40", description: "DAX 40", category: "indices", digits: 1, spreadPoints: 18, contractSize: 1, quote: "USD", basePrice: 18642.5, hourlyVol: 0.0015, defaultVolume: 1 },
  { id: "BTCUSD", description: "Bitcoin vs US Dollar", category: "crypto", digits: 2, spreadPoints: 1400, contractSize: 1, quote: "USD", basePrice: 67480, hourlyVol: 0.01, defaultVolume: 0.1 },
  { id: "ETHUSD", description: "Ethereum vs US Dollar", category: "crypto", digits: 2, spreadPoints: 180, contractSize: 1, quote: "USD", basePrice: 3248.5, hourlyVol: 0.012, defaultVolume: 0.2 },
];

const BY_ID = new Map(SYMBOLS.map((s) => [s.id, s]));

export function getSymbol(id: string): SymbolSpec | undefined {
  return BY_ID.get(id);
}

export function pointOf(digits: number): number {
  return 10 ** -digits;
}

export function pipSizeOf(spec: SymbolSpec): number {
  if (spec.category === "forex") return spec.quote === "JPY" ? 0.01 : 0.0001;
  return pointOf(spec.digits);
}

export const CATEGORIES: { id: Category | "all"; label: string }[] = [
  { id: "all", label: "All" },
  { id: "forex", label: "Forex" },
  { id: "metals", label: "Metals" },
  { id: "energy", label: "Energy" },
  { id: "indices", label: "Indices" },
  { id: "crypto", label: "Crypto" },
];
