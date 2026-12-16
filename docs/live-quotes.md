# Live quotes

The terminal gets a batched set of bid/ask quotes from Biquote's public API,
including forex, metals, energy, indices, and crypto where Biquote currently has
fresh data. The server polls one batch once per second and briefly caches it, so
no browser-side API key or provider token is needed. Quotes older than five
minutes or from a closed market are marked unavailable and cannot be traded.

Biquote data is sourced from broker/MT5 feeds and is indicative, not
exchange-official. Coverage can vary by instrument and market hours; instruments
without a fresh quote remain unavailable rather than falling back to fabricated
bid/ask values.

Biquote also supplies historical OHLC candles without an API key. The terminal
requests one batch per chart symbol/timeframe and caches it for one minute.
Biquote keeps a rolling history window rather than an unlimited archive, so a
symbol or timeframe may have fewer bars available. If no candles are available,
the chart labels its fallback bars as simulated. Paper-trade execution remains
simulated and requires actual bid/ask values.
