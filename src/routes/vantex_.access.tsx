import { createFileRoute } from "@tanstack/react-router";
import * as Select from "@radix-ui/react-select";
import { useEffect, useState, type FormEvent } from "react";
import {
  Bot,
  Building2,
  ChartNoAxesColumn,
  ChevronDown,
  Eye,
  EyeOff,
  IdCard,
  Laptop,
  LockKeyhole,
  Monitor,
  Moon,
  Server,
  Smartphone,
  SlidersHorizontal,
  Wrench,
  X,
} from "lucide-react";
import { AppAccountGate } from "@/components/auth/AppAccountGate";
import {
  BROKER_ICON_PATHS,
  BROKER_OPTIONS,
  BROKER_SERVER_PRESETS,
} from "@/lib/terminal/brokers";
import {
  getVantexAccessState,
  revokeVantexAccess,
  verifyVantexAccessCode,
} from "@/lib/terminal/vantex-access.functions";

export const Route = createFileRoute("/vantex_/access")({
  head: () => ({ meta: [{ title: "VANTEX Access Code" }] }),
  component: VantexAccessPage,
});

function VantexAccessPage() {
  return (
    <AppAccountGate returnTo="/vantex/access">
      <AccessCodeScreen />
    </AppAccountGate>
  );
}

function BrokerMark({ broker }: { broker: string }) {
  const iconPath = BROKER_ICON_PATHS[broker];
  if (iconPath) {
    return (
      <img
        alt=""
        className="size-8 shrink-0 rounded-lg border border-line bg-white p-1 object-contain"
        src={iconPath}
      />
    );
  }
  return (
    <span className="grid size-8 shrink-0 place-items-center rounded-lg border border-line bg-raised text-accent">
      <Building2 aria-hidden="true" className="size-4" />
    </span>
  );
}

function AccessCodeScreen() {
  const [pageState, setPageState] = useState<
    "checking" | "ready" | "error" | "revoke-confirm"
  >("checking");
  const [code, setCode] = useState("");
  const [selectedBroker, setSelectedBroker] = useState("ftmo");
  const [selectedPlatform, setSelectedPlatform] = useState("");
  const [selectedServer, setSelectedServer] = useState("");
  const [runningOn, setRunningOn] = useState("ios");
  const [showCode, setShowCode] = useState(false);
  const [lightTheme, setLightTheme] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const [error, setError] = useState("");
  const [platformGuide, setPlatformGuide] = useState<"windows" | "macos" | null>(null);

  const serverPresets = BROKER_SERVER_PRESETS[selectedBroker] ?? [];

  useEffect(() => {
    let active = true;
    getVantexAccessState()
      .then(({ granted }) => {
        if (!active) return;
        if (granted) {
          if (new URLSearchParams(window.location.search).get("manageAccess") === "1") {
            setPageState("revoke-confirm");
            return;
          }
          window.location.replace("/vantex");
          return;
        }
        setPageState("ready");
      })
      .catch((accessError: unknown) => {
        if (!active) return;
        setError(
          accessError instanceof Error ? accessError.message : "Unable to check VANTEX access.",
        );
        setPageState("error");
      });
    return () => {
      active = false;
    };
  }, []);

  async function revokeAccess() {
    setError("");
    setRevoking(true);
    try {
      await revokeVantexAccess();
      setPageState("ready");
    } catch (revokeError) {
      setError(
        revokeError instanceof Error
          ? revokeError.message
          : "Could not remove VANTEX access. Try again.",
      );
    } finally {
      setRevoking(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setSubmitting(true);
    try {
      await verifyVantexAccessCode({ data: { code } });
      window.location.replace("/vantex");
    } catch (submitError) {
      setError(
        submitError instanceof Error
          ? submitError.message
          : "Could not verify the access code. Try again.",
      );
      setSubmitting(false);
    }
  }

  if (pageState === "revoke-confirm") {
    return (
      <main className="vantex-login-shell grid min-h-dvh place-items-center overflow-hidden px-4 py-8 text-ink">
        <section className="vantex-login-card relative w-full max-w-md overflow-hidden rounded-[1.65rem] border border-line bg-panel p-5 shadow-2xl sm:p-8">
          <div className="vantex-login-card-glow" aria-hidden="true" />
          <div className="relative space-y-4">
            <p className="font-mono text-[0.65rem] uppercase tracking-[0.22em] text-accent">
              VANTEX AI
            </p>
            <h1 className="text-xl font-semibold">Access is already active</h1>
            <p className="text-sm leading-6 text-mute">
              Revoke your current access to open the access-code form. You will need a valid code
              to return to the dashboard.
            </p>
            {error ? (
              <p
                className="rounded-md border border-down/40 bg-down/10 px-3 py-2 text-sm text-down"
                role="alert"
              >
                {error}
              </p>
            ) : null}
            <button
              className="vantex-login-submit"
              disabled={revoking}
              onClick={() => void revokeAccess()}
              type="button"
            >
              {revoking ? "Removing access…" : "Revoke access and continue"}
            </button>
            <button
              className="w-full py-2 text-sm font-medium text-mute"
              onClick={() => window.location.replace("/vantex")}
              type="button"
            >
              Keep dashboard access
            </button>
          </div>
        </section>
      </main>
    );
  }

  return (
    <div
      className="access-screen mx-auto min-h-dvh max-w-[430px] bg-desk text-ink"
      data-theme={lightTheme ? "light" : "dark"}
    >
      <header className="access-page-header flex min-h-[96px] items-center gap-3 px-4 py-3">
        <span className="access-brand-mark grid size-[64px] shrink-0 place-items-center overflow-hidden rounded-[1.1rem] text-accent">
          <img alt="" aria-hidden="true" className="size-full object-cover" src="/vantex-ai-logo.png" />
        </span>
        <div className="access-header-copy min-w-0 flex-1">
          <p className="access-header-kicker">VANTEX AI</p>
          <h1 className="truncate text-[15px] font-semibold leading-5 sm:text-lg">
            Scalper Expert Advisor
          </h1>
          <p className="access-header-status">
            <span aria-hidden="true" /> Secure setup
          </p>
        </div>
        <button
          aria-label={lightTheme ? "Switch to dark theme" : "Switch to light theme"}
          aria-pressed={lightTheme}
          className="access-theme-toggle grid size-11 shrink-0 place-items-center rounded-xl border border-accent/50 bg-panel"
          onClick={() => setLightTheme((current) => !current)}
          type="button"
        >
          <span className="grid size-8 place-items-center rounded-lg bg-accent text-white">
            <Moon aria-hidden="true" className="size-5 fill-current" />
          </span>
        </button>
      </header>

      <main className="access-page-main space-y-5 px-5 pb-36 pt-5">
        <section aria-labelledby="access-intro-title" className="access-intro">
          <div className="access-intro-topline">
            <p>Access configuration</p>
            <span className="access-intro-secure">
              <LockKeyhole aria-hidden="true" className="size-3" />
              Secure gateway
            </span>
          </div>
          <h2 id="access-intro-title">Build your trading profile</h2>
          <p className="access-intro-description">
            Choose your broker, platform, and device to continue.
          </p>
          <div className="access-intro-step">
            <span>Step 01 / Broker &amp; platform</span>
            <strong>01 <span>/ 03</span></strong>
          </div>
          <div
            className="access-progress-rail"
            aria-label="Setup progress: step 1 of 3"
          >
            <span className="is-active" />
            <span />
            <span />
          </div>
        </section>
        <section
          aria-label="VANTEX workspace modules"
          className="access-feature-section"
        >
          <div className="access-feature-heading">
            <div>
              <p>Workspace modules</p>
              <span>Tools available after access</span>
            </div>
            <span className="access-feature-gate">
              <LockKeyhole aria-hidden="true" className="size-3" />
              Access required
            </span>
          </div>
          <nav
            aria-label="Dashboard sections, available after access"
            className="access-feature-nav grid grid-cols-3 gap-2"
          >
            {[
              { label: "Strategy settings", Icon: SlidersHorizontal },
              { label: "Position control", Icon: ChartNoAxesColumn },
              { label: "Live overview", Icon: Eye },
            ].map(({ label, Icon }) => (
              <button
                className="access-feature-card"
                disabled
                key={label}
                title="Available after access"
                type="button"
              >
                <span className="access-feature-card-top">
                  <span className="access-feature-icon">
                    <Icon aria-hidden="true" className="size-4" />
                  </span>
                  <span className="access-feature-lock">
                    <LockKeyhole aria-hidden="true" className="size-3" />
                    Locked
                  </span>
                </span>
                <span className="access-feature-label">{label}</span>
              </button>
            ))}
          </nav>
        </section>

        <div aria-label="Support channels" className="access-support-grid grid grid-cols-2 gap-3">
          <a
            className="flex min-h-[58px] min-w-0 items-center gap-3 rounded-full border-2 border-accent bg-panel px-3 text-sm text-ink"
            href="https://t.me/Gordon_Bryant_Ai"
            rel="noopener noreferrer"
            target="_blank"
          >
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-raised text-accent">
              <svg
                aria-hidden="true"
                className="size-5 fill-current"
                viewBox="0 0 24 24"
                xmlns="http://www.w3.org/2000/svg"
              >
                <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
              </svg>
            </span>
            <span className="truncate">Gordon Bryant AI</span>
          </a>
          <div className="flex min-h-[58px] min-w-0 items-center gap-3 rounded-full border border-line bg-panel px-3 text-sm text-mute">
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-raised text-up">
              <img
                className="support-icon-image"
                src="/whatsapp.svg"
                width="34"
                height="34"
                alt=""
                aria-hidden="true"
              />
            </span>
            <span className="truncate">WhatsApp</span>
          </div>
        </div>

        <form
          className="access-config-form space-y-4"
          id="vantex-access-code-form"
          onSubmit={(event) => void submit(event)}
        >
          <div className="access-config-heading">
            <div>
              <p>Connection profile</p>
              <span>Broker, platform and runtime</span>
            </div>
            <strong>01</strong>
          </div>
          <div>
            <label className="block text-base" htmlFor="vantex-access-broker">
              Broker
            </label>
            <Select.Root
              onValueChange={(broker) => {
                setSelectedBroker(broker);
                setSelectedServer("");
              }}
              value={selectedBroker}
            >
              <Select.Trigger
                aria-label="Broker"
                className="mt-2 flex min-h-[60px] w-full items-center justify-between rounded-2xl border border-line bg-panel px-4 text-left text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30"
                id="vantex-access-broker"
              >
                <span className="flex min-w-0 items-center gap-3">
                  <Select.Value placeholder="Select broker" />
                </span>
                <Select.Icon>
                  <ChevronDown aria-hidden="true" className="size-5 text-accent" />
                </Select.Icon>
              </Select.Trigger>
              <Select.Portal>
                <Select.Content
                  className="z-50 max-h-80 min-w-[var(--radix-select-trigger-width)] overflow-hidden rounded-xl border border-line bg-panel p-1 text-ink shadow-xl"
                  position="popper"
                  sideOffset={6}
                >
                  <Select.Viewport>
                    {BROKER_OPTIONS.map((broker) => (
                      <Select.Item
                        className="relative flex min-h-12 cursor-pointer select-none items-center rounded-lg px-3 py-2 pr-9 text-sm outline-none data-[highlighted]:bg-raised"
                        key={broker.value}
                        value={broker.value}
                      >
                        <Select.ItemText>
                          <span className="flex items-center gap-3">
                            <BrokerMark broker={broker.value} />
                            {broker.label}
                          </span>
                        </Select.ItemText>
                      </Select.Item>
                    ))}
                  </Select.Viewport>
                </Select.Content>
              </Select.Portal>
            </Select.Root>
          </div>

          <div>
            <label className="block text-base" htmlFor="vantex-access-platform">
              Platform
            </label>
            <div className="relative mt-2">
              <ChartNoAxesColumn
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-accent"
              />
              <select
                className="min-h-[60px] w-full appearance-none rounded-2xl border border-line bg-panel py-3 pl-12 pr-12 text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30"
                id="vantex-access-platform"
                onChange={(event) => setSelectedPlatform(event.currentTarget.value)}
                value={selectedPlatform}
              >
                <option value="">Select your platform</option>
                <option value="mt4">MetaTrader 4</option>
                <option value="mt5">MetaTrader 5</option>
                <option value="ctrader">cTrader</option>
                <option value="tradingview">TradingView</option>
                <option value="dxtrade">DXtrade</option>
                <option value="match-trader">Match-Trader</option>
                <option value="tradelocker">TradeLocker</option>
                <option value="ninjatrader">NinjaTrader</option>
                <option value="tradestation">TradeStation</option>
                <option value="thinkorswim">thinkorswim</option>
                <option value="xstation5">xStation 5</option>
                <option value="deriv-x">Deriv X</option>
                <option value="deriv-ctrader">Deriv cTrader</option>
                <option value="sirix">Sirix</option>
                <option value="prorealtime">ProRealTime</option>
                <option value="sierra-chart">Sierra Chart</option>
                <option value="quantower">Quantower</option>
                <option value="motivewave">MotiveWave</option>
                <option value="multicharts">MultiCharts</option>
                <option value="tradeovate">Tradeovate</option>
                <option value="jforex">JForex</option>
                <option value="thinktrader">ThinkTrader</option>
                <option value="iress">IRESS</option>
                <option value="webtrader">WebTrader</option>
                <option value="broker-app">Broker&apos;s own app</option>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-4 top-1/2 size-5 -translate-y-1/2 text-accent"
              />
            </div>
          </div>

          <fieldset>
            <legend className="mb-2 text-base">Where the bot is running</legend>
            <div className="grid grid-cols-2 gap-2.5">
              {[
                { id: "windows", label: "Windows", Icon: Monitor },
                { id: "android", label: "Android", Icon: Bot },
                { id: "ios", label: "iOS", Icon: Smartphone },
                { id: "macos", label: "macOS", Icon: Laptop },
              ].map(({ id, label, Icon }) => (
                <button
                  aria-pressed={runningOn === id}
                  className={`flex min-h-[58px] items-center justify-center gap-3 rounded-2xl border px-3 text-base transition-colors ${
                    runningOn === id
                      ? "border-accent bg-raised text-accent"
                      : "border-line bg-panel text-ink hover:border-accent/60"
                  }`}
                  key={id}
                  onClick={() => {
                    setRunningOn(id);
                    if (id === "windows" || id === "macos") setPlatformGuide(id);
                  }}
                  type="button"
                >
                  <Icon aria-hidden="true" className="size-5 text-accent" />
                  {label}
                </button>
              ))}
            </div>
          </fieldset>

          <div>
            <label className="block text-base" htmlFor="vantex-access-account-id">
              Broker Account ID
            </label>
            <div className="access-input-wrap mt-2">
              <IdCard aria-hidden="true" className="size-5 shrink-0 text-accent" />
              <input
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent py-3 text-base outline-none placeholder:text-mute"
                id="vantex-access-account-id"
                inputMode="numeric"
                placeholder="e.g. 1112233"
                type="text"
              />
            </div>
          </div>

          <div>
            <label className="block text-base" htmlFor="vantex-access-server">
              Broker Server Name
            </label>
            <div className="relative mt-2">
              <Server
                aria-hidden="true"
                className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-accent"
              />
              <select
                className="min-h-[60px] w-full appearance-none rounded-2xl border border-line bg-panel py-3 pl-12 pr-12 text-ink outline-none focus-visible:border-accent focus-visible:ring-2 focus-visible:ring-accent/30"
                id="vantex-access-server"
                onChange={(event) => setSelectedServer(event.currentTarget.value)}
                value={selectedServer}
              >
                <option value="">Select your broker server</option>
                {serverPresets.map((server) => (
                  <option key={server.value} value={server.value}>
                    {server.label}
                  </option>
                ))}
                <option value="manual">Enter server manually</option>
              </select>
              <ChevronDown
                aria-hidden="true"
                className="pointer-events-none absolute right-4 top-1/2 size-5 -translate-y-1/2 text-accent"
              />
            </div>
            {selectedServer === "manual" ? (
              <div className="access-input-wrap mt-2">
                <input
                  autoComplete="off"
                  className="min-w-0 flex-1 bg-transparent py-3 text-base outline-none placeholder:text-mute"
                  placeholder="Enter your broker server"
                  type="text"
                />
              </div>
            ) : null}
          </div>

          <div>
            <label className="block text-base" htmlFor="vantex-access-broker-password">
              Password
            </label>
            <div className="access-input-wrap mt-2">
              <LockKeyhole aria-hidden="true" className="size-5 shrink-0 text-accent" />
              <input
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent py-3 text-base outline-none placeholder:text-mute"
                id="vantex-access-broker-password"
                placeholder="Password"
                type="password"
              />
            </div>
          </div>

          <div>
            <label className="block text-base" htmlFor="vantex-access-code">
              Access Code
            </label>
            <div className="access-input-wrap mt-2">
              <LockKeyhole aria-hidden="true" className="size-5 shrink-0 text-accent" />
              <input
                autoComplete="off"
                className="min-w-0 flex-1 bg-transparent py-3 text-base outline-none placeholder:text-mute"
                id="vantex-access-code"
                maxLength={128}
                onChange={(event) => setCode(event.currentTarget.value)}
                placeholder="Access Code"
                required
                type={showCode ? "text" : "password"}
                value={code}
              />
              <button
                aria-label={showCode ? "Hide access code" : "Show access code"}
                className="grid size-10 shrink-0 place-items-center rounded-lg text-accent hover:bg-raised"
                onClick={() => setShowCode((visible) => !visible)}
                type="button"
              >
                {showCode ? (
                  <EyeOff aria-hidden="true" className="size-5" />
                ) : (
                  <Eye aria-hidden="true" className="size-5" />
                )}
              </button>
            </div>
            <p className="mt-2 text-xs leading-5 text-mute">
              Broker details are not sent or saved here. Only the access code is verified.
            </p>
            {pageState === "checking" ? (
              <p className="mt-2 text-xs text-mute" role="status">
                Checking access…
              </p>
            ) : null}
            {error ? (
              <p
                className="mt-2 rounded-lg border border-down/40 bg-down/10 px-3 py-2 text-sm text-down"
                role="alert"
              >
                {error}
              </p>
            ) : null}
            {pageState === "error" ? (
              <button
                className="mt-2 min-h-10 rounded-lg border border-line px-3 text-sm text-mute hover:bg-raised hover:text-ink"
                onClick={() => window.location.reload()}
                type="button"
              >
                Retry access check
              </button>
            ) : null}
          </div>
        </form>
      </main>

      <footer className="fixed inset-x-0 bottom-0 z-10 mx-auto w-full max-w-[430px] border-t border-line bg-desk/95 px-5 pt-4 pb-[calc(env(safe-area-inset-bottom)+1rem)] backdrop-blur">
        <button
          className="access-submit mx-auto flex min-h-[56px] w-full items-center justify-center rounded-2xl px-5 text-base font-semibold disabled:cursor-not-allowed disabled:opacity-50"
          disabled={!code.trim() || submitting || pageState !== "ready"}
          form="vantex-access-code-form"
          type="submit"
        >
          {submitting ? "Verifying…" : "Sign in"}
        </button>
      </footer>
      {platformGuide ? (
        <div
          aria-modal="true"
          className="fixed inset-0 z-[80] flex items-end justify-center bg-black/70 px-3 pb-3 backdrop-blur-sm"
          role="dialog"
          aria-labelledby="platform-guide-title"
        >
          <section className="access-windows-guide w-full max-w-[430px] overflow-hidden rounded-[1.75rem] border border-accent/35 bg-desk text-ink shadow-2xl">
            <div className="access-windows-guide-head flex items-start justify-between gap-3 border-b border-line px-5 pb-4 pt-5">
              <div>
                <p className="text-[0.65rem] font-semibold uppercase tracking-[0.18em] text-accent">
                  {platformGuide === "macos" ? "macOS setup" : "Windows setup"}
                </p>
                <h2 id="platform-guide-title" className="mt-1 text-xl font-semibold">
                  Install the EA in MT5 first
                </h2>
              </div>
              <button
                aria-label="Close setup guide"
                className="grid size-10 shrink-0 place-items-center rounded-full border border-line bg-panel text-mute"
                onClick={() => setPlatformGuide(null)}
                type="button"
              >
                <X aria-hidden="true" className="size-4" />
              </button>
            </div>
            <div className="max-h-[62dvh] overflow-y-auto px-5 py-4">
              {platformGuide === "macos" ? (
                <p className="mb-3 text-sm leading-5 text-mute">
                  On macOS, Scalper Expert Advisor runs inside MetaTrader 5. Compile it with MetaEditor, then load it onto your chart.
                </p>
              ) : null}
              <ol className="access-windows-guide-steps">
                {[
                  {
                    title: "Open MetaEditor",
                    text: "In MetaTrader 5, open MetaEditor.",
                    Icon: Monitor,
                    key: platformGuide === "macos" ? "fn + F4" : "F4",
                  },
                  {
                    title: "Compile the EA",
                    text: "Open the Scalper Expert Advisor file and press Compile. It should finish with 0 errors.",
                    Icon: Wrench,
                    key: platformGuide === "macos" ? "fn + F7" : "F7",
                  },
                  {
                    title: "Load it in MT5",
                    text: "From Navigator → Expert Advisors, drag Scalper Expert Advisor onto your chart.",
                    Icon: ChartNoAxesColumn,
                    key: null,
                  },
                  {
                    title: "Set it up",
                    text: "Check the inputs, allow Algo Trading and press OK.",
                    Icon: SlidersHorizontal,
                    key: null,
                  },
                ].map(({ title, text, Icon, key }, index) => (
                  <li className="access-windows-guide-step" key={title}>
                    <span className="access-windows-guide-icon">
                      <Icon aria-hidden="true" className="size-5" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <h3>{index + 1}. {title}</h3>
                        {key ? <kbd>{key}</kbd> : null}
                      </div>
                      <p>{text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
            <div className="border-t border-line p-4">
              <button
                className="access-windows-guide-button"
                onClick={() => setPlatformGuide(null)}
                type="button"
              >
                Got it
              </button>
            </div>
          </section>
        </div>
      ) : null}
    </div>
  );
}
