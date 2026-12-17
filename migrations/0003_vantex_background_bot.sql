update shared_paper_accounts
set state = state || jsonb_build_object(
  'vantexBot',
  jsonb_build_object(
    'running', false,
    'symbol', 'EURUSD',
    'volume', 0.01,
    'status', 'Bot stopped. Start it to run live-market paper trades.',
    'wins', 0,
    'losses', 0,
    'closes', 0,
    'ticket', null,
    'openedAt', null,
    'stopAfterClose', false,
    'simulation', null,
    'lastTickAt', 0,
    'events', '[]'::jsonb
  )
)
where not (state ? 'vantexBot');
