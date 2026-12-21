import { formatMoney } from "./math.ts";
import { accountMetrics } from "./trading.ts";
import { MAX_PAPER_ACCOUNT_BALANCE } from "./shared-account.ts";
import type { PaperFundsDirection, PaperFundsTransaction, Position, Quote } from "./types.ts";

export const PAPER_WITHDRAWAL_PROCESSING_MS = 10 * 60 * 1000;

type PaperFundsAccount = {
  balance: number;
  leverage: number;
  positions: Position[];
  paperFundsTransactions: PaperFundsTransaction[];
};

export type PaperFundsResult =
  { ok: true; balance: number; transaction: PaperFundsTransaction } | { ok: false; error: string };

export function getPaperWithdrawalStatus(
  createdAt: number,
  now = Date.now(),
): "processing" | "successful" {
  return now - createdAt >= PAPER_WITHDRAWAL_PROCESSING_MS ? "successful" : "processing";
}

export function summarizePaperFundsTransactions(
  transactions: readonly PaperFundsTransaction[],
  cutoff: number,
): { deposit: number; withdrawal: number } {
  return transactions.reduce(
    (totals, transaction) => {
      if (transaction.createdAt < cutoff) return totals;
      totals[transaction.direction] += transaction.amount;
      return totals;
    },
    { deposit: 0, withdrawal: 0 },
  );
}

export function preparePaperFundsTransaction(
  account: PaperFundsAccount,
  direction: PaperFundsDirection,
  amount: number,
  quotes: Record<string, Quote>,
  createdAt = Date.now(),
  detail?: string,
): PaperFundsResult {
  const cents = Math.round(amount * 100);
  if (!Number.isFinite(amount) || cents <= 0 || Math.abs(amount * 100 - cents) > 1e-7) {
    return { ok: false, error: "Enter an amount greater than zero with up to 2 decimals." };
  }

  const amountInDollars = cents / 100;
  if (direction === "withdrawal") {
    const metrics = accountMetrics(account.positions, quotes, account.balance, account.leverage);
    const available = Math.max(0, Math.min(account.balance, metrics.free));
    if (amountInDollars > available) {
      return {
        ok: false,
        error: `You can withdraw up to $${formatMoney(available)} from free margin.`,
      };
    }
  }

  const balance =
    direction === "deposit" ? account.balance + amountInDollars : account.balance - amountInDollars;
  if (balance > MAX_PAPER_ACCOUNT_BALANCE) {
    return {
      ok: false,
      error: `The account balance cannot exceed $${formatMoney(MAX_PAPER_ACCOUNT_BALANCE)}.`,
    };
  }

  return {
    ok: true,
    balance,
    transaction: {
      id: `${createdAt}-${account.paperFundsTransactions.length}`,
      createdAt,
      direction,
      amount: amountInDollars,
      ...(detail ? { detail } : {}),
    },
  };
}
