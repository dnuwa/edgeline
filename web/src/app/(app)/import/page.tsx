'use client';

import { useState } from 'react';
import { NoAccount, useApp } from '@/components/AppShell';
import { Card, buttonCls } from '@/components/ui';
import { api, type ImportResult } from '@/lib/api';

const FORMAT_NAMES = { 'mt5-html': ' (MT5 report, HTML)', 'mt5-xlsx': ' (MT5 report, Excel)', csv: ' (CSV)' } as const;

export default function ImportPage() {
  const { account } = useApp();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  if (!account) return <NoAccount />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file || !account) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      setResult(await api.importFile(account.id, file));
    } catch (err) {
      setError((err as Error).message);
    }
    setBusy(false);
  }

  const offsetH = account.serverUtcOffsetMinutes / 60;

  return (
    <div className="max-w-2xl space-y-4">
      <Card title={`Import trades into ${account.name}`}>
        <form onSubmit={submit} className="space-y-4">
          <input
            type="file"
            accept=".csv,.htm,.html,.xlsx,text/csv,text/html,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="block w-full text-sm text-slate-300 file:mr-3 file:rounded-md file:border-0 file:bg-slate-800 file:px-3 file:py-2 file:text-slate-100"
          />
          <button className={buttonCls} disabled={!file || busy}>
            {busy ? 'Importing…' : 'Import'}
          </button>
        </form>
        {error && <p className="mt-3 text-sm text-rose-300">{error}</p>}
        {result && (
          <div className="mt-4 space-y-2 text-sm">
            <p className="text-emerald-300">
              {result.inserted} new trades, {result.updated} already there and updated
              {FORMAT_NAMES[result.format]}.
            </p>
            {result.errors.length > 0 && (
              <div className="rounded-md bg-rose-950 p-3 text-rose-200">
                <p className="mb-1 font-medium">{result.errors.length} rows skipped:</p>
                <ul className="list-disc pl-5">
                  {result.errors.slice(0, 20).map((er) => (
                    <li key={`${er.row}-${er.message}`}>
                      {er.row ? `Row ${er.row}: ` : ''}
                      {er.message}
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </Card>

      <Card title="Which files work">
        <ul className="list-disc space-y-2 pl-5 text-sm text-slate-300">
          <li>
            <strong>MT5 report:</strong> in MetaTrader 5, open the Toolbox, go to <em>History</em>, right-click,
            choose <em>Report</em> and save it as Excel or HTML. Upload the file as it is: Edgeline reads its
            Positions table, even if the file name ends in .csv.
          </li>
          <li>
            <strong>CSV:</strong> needs columns for symbol, type (buy/sell), open time, close time and profit. Lots,
            prices, commission, swap and a position/ticket number are optional. The ticket number stops duplicates if
            you import the same trades twice.
          </li>
          <li>
            Times without a time zone are read as broker server time, which is UTC{offsetH >= 0 ? '+' : ''}
            {offsetH} for this account (change it under Accounts).
          </li>
        </ul>
      </Card>
    </div>
  );
}
