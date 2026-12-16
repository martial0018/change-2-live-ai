import { useEffect } from "react";
import { Group, Panel, Separator } from "react-resizable-panels";
import { ChartPane } from "@/components/terminal/ChartPane";
import { Dialogs } from "@/components/terminal/Dialogs";
import { MarketRuntime } from "@/components/terminal/MarketRuntime";
import { MarketWatch } from "@/components/terminal/MarketWatch";
import { MenuBar } from "@/components/terminal/MenuBar";
import { Navigator } from "@/components/terminal/Navigator";
import { PhoneApp } from "@/components/terminal/PhoneApp";
import { StatusBar } from "@/components/terminal/StatusBar";
import { ToolBar } from "@/components/terminal/ToolBar";
import { Toolbox } from "@/components/terminal/Toolbox";
import { getSymbol } from "@/lib/terminal/symbols";
import { useTerminal } from "@/lib/terminal/store";

export function Terminal({ phonePreview = false }: { phonePreview?: boolean }) {
  const toast = useTerminal((s) => s.toast);
  const dismissToast = useTerminal((s) => s.dismissToast);
  const showWatch = useTerminal((s) => s.showWatch);
  const showNav = useTerminal((s) => s.showNav);
  const showToolbox = useTerminal((s) => s.showToolbox);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "F9") return;
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      event.preventDefault();
      const state = useTerminal.getState();
      state.openDialog({ type: "order", symbol: state.symbol });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("pane") !== "chart") return;
    const symbol = params.get("symbol");
    const state = useTerminal.getState();
    if (symbol && getSymbol(symbol)) state.selectSymbol(symbol);
    state.setMobilePane("chart");
    params.delete("pane");
    params.delete("symbol");
    const search = params.toString();
    window.history.replaceState(
      null,
      "",
      `${window.location.pathname}${search ? `?${search}` : ""}`,
    );
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => dismissToast(), 3400);
    return () => window.clearTimeout(timer);
  }, [toast, dismissToast]);

  return (
    <div
      className={`flex h-dvh flex-col overflow-hidden bg-desk text-ink ${
        phonePreview ? "mx-auto w-full max-w-[430px] border-x border-line" : ""
      }`}
    >
      <MarketRuntime source="meridian" />
      {!phonePreview ? <MenuBar /> : null}
      {!phonePreview ? <ToolBar /> : null}
      {toast && !phonePreview ? (
        <div
          role="status"
          className="hidden shrink-0 border-b border-line bg-raised px-3 py-2 text-data text-ink md:block"
        >
          {toast}
        </div>
      ) : null}
      <div className="min-h-0 flex-1">
        {phonePreview ? (
          <div className="mt5-phone h-full">
            <PhoneApp />
          </div>
        ) : (
          <>
            <div className="hidden h-full md:block">
              <DesktopWorkspace key={`${showWatch}-${showNav}-${showToolbox}`} />
            </div>
            <div className="mt5-phone h-full md:hidden">
              <PhoneApp />
            </div>
          </>
        )}
      </div>
      {!phonePreview ? <StatusBar /> : null}
      <div className="mt5-phone md:contents">
        <Dialogs />
      </div>
    </div>
  );
}

function DesktopWorkspace() {
  const showWatch = useTerminal((s) => s.showWatch);
  const showNav = useTerminal((s) => s.showNav);
  const showToolbox = useTerminal((s) => s.showToolbox);

  return (
    <Group orientation="vertical" className="h-full">
      <Panel
        defaultSize={showToolbox ? "72%" : "100%"}
        minSize="36%"
        style={{ overflow: "hidden" }}
      >
        {showWatch ? (
          <Group orientation="horizontal" className="h-full">
            <Panel defaultSize="26%" minSize={220} maxSize="42%" style={{ overflow: "hidden" }}>
              {showNav ? (
                <Group orientation="vertical" className="h-full">
                  <Panel defaultSize="62%" minSize="28%" style={{ overflow: "hidden" }}>
                    <MarketWatch />
                  </Panel>
                  <Separator />
                  <Panel defaultSize="38%" minSize="16%" style={{ overflow: "hidden" }}>
                    <Navigator />
                  </Panel>
                </Group>
              ) : (
                <MarketWatch />
              )}
            </Panel>
            <Separator />
            <Panel minSize="30%" style={{ overflow: "hidden" }}>
              <ChartPane />
            </Panel>
          </Group>
        ) : (
          <ChartPane />
        )}
      </Panel>
      {showToolbox ? <Separator /> : null}
      {showToolbox ? (
        <Panel defaultSize="28%" minSize="14%" style={{ overflow: "hidden" }}>
          <Toolbox />
        </Panel>
      ) : null}
    </Group>
  );
}
