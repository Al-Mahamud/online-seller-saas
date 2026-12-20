import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Check, ChevronLeft, Clock, Landmark, Printer } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import { hasRole, useBusiness } from "@/api/business";
import { api, call } from "@/api/client";
import { errorMessages } from "@/api/query";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useLooseT } from "@/i18n/pages";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  billingChanged,
  type Invoice,
  invoicePrintUrl,
  invoiceQuery,
  payOptionsQuery,
  plansQuery,
  sendMoneyQrUrl,
  usePlanName,
  WALLET_MARK,
} from "./api";

const route = getRouteApi("/_app/billing/invoices/$invoiceId");

const CARD = "rounded-2xl border bg-card shadow-[0_1px_2px_rgba(7,26,20,0.04)]";

/** A step's mark: its number, a tick once the seller has done it, or a clock for what we do. */
type Mark = { number: string } | "done" | "ours";

/** One step of paying, on a line joining it to the next. */
function Step({ mark, title, children }: { mark: Mark; title: string; children?: ReactNode }) {
  return (
    <li className="group flex gap-3 sm:gap-4">
      <div className="flex flex-col items-center">
        <span
          className={cn(
            "flex size-8 flex-none items-center justify-center rounded-full font-semibold",
            mark === "done"
              ? "bg-accent text-accent-foreground"
              : mark === "ours"
                ? "bg-muted text-muted-foreground"
                : "bg-primary text-primary-foreground",
          )}
        >
          {mark === "done" ? (
            <Check aria-hidden="true" className="size-4" strokeWidth={3} />
          ) : mark === "ours" ? (
            <Clock aria-hidden="true" className="size-4" />
          ) : (
            mark.number
          )}
        </span>
        <span aria-hidden="true" className="my-1.5 w-0.5 flex-1 bg-border group-last:hidden" />
      </div>
      <div className="min-w-0 flex-1 pb-6 group-last:pb-0">
        <p className={cn("mt-0.5 text-lead font-semibold", mark === "ours" && "text-[#3E4842]")}>{title}</p>
        {children}
      </div>
    </li>
  );
}

/** bKash's TrxIDs are 10 letters and digits, Nagad's 8; the server allows 6 to 20. */
const TRX_ID = /^[A-Z0-9]{6,20}$/;

/** A button to copy a value, saying so once copied. */
function CopyButton({ value, plain }: { value: string; plain?: boolean }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className={cn(
        "flex h-10 flex-none cursor-pointer items-center gap-1.5 rounded-[10px] px-3 text-sm font-semibold text-primary",
        plain ? "hover:bg-muted" : "border border-input bg-card hover:bg-muted",
      )}
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => setCopied(true));
      }}
    >
      {copied && <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />}
      {copied ? t("billing.copied") : t("billing.copy")}
    </button>
  );
}

/** An 11-digit phone number as 01711-223344, easier to read out and check. */
const spaced = (number: string) => (/^\d{11}$/.test(number) ? `${number.slice(0, 5)}-${number.slice(5)}` : number);

/** The card that says how to pay an open invoice, under its own heading. */
function PayCard({ mark, title, children }: { mark: ReactNode; title: string; children: ReactNode }) {
  const loose = useLooseT();
  const id = useId();
  return (
    <section aria-labelledby={id} className={CARD}>
      <header className="flex items-center gap-3.5 border-b px-5 py-4 sm:px-6 sm:py-5">
        {mark}
        <div className="min-w-0">
          <h2 id={id} className="text-lead leading-snug font-semibold sm:text-heading">
            {title}
          </h2>
          <p className="mt-0.5 text-sm text-muted-foreground sm:text-body">{loose("pay.invoice.howTo")}</p>
        </div>
      </header>
      <div className="p-5 sm:p-6">{children}</div>
    </section>
  );
}

/** The invoice number to write as the payment's reference. */
function ReferenceStep({ number, mark }: { number: string; mark: Mark }) {
  const { t } = useTranslation();
  const loose = useLooseT();
  return (
    <Step mark={mark} title={t("billing.step2")}>
      <div className="mt-2 flex flex-wrap items-center gap-1.5">
        <span className="rounded-[10px] border border-dashed border-input bg-background px-3 py-1 font-semibold tracking-wide">
          {number}
        </span>
        <CopyButton value={number} plain />
      </div>
      <p className="mt-1.5 text-sm text-muted-foreground">{loose("pay.invoice.reference")}</p>
    </Step>
  );
}

/**
 * Paying by Send Money to Chintaless's bKash or Nagad: the number (and its QR code), then the
 * TrxID from the wallet's message, which the admin matches before turning the plan on.
 */
function SendMoneyCard({ invoice, owner }: { invoice: Invoice; owner: boolean }) {
  const loose = useLooseT();
  const { t } = useTranslation();
  const format = useFormat();
  const queryClient = useQueryClient();
  const fieldId = useId();
  const sendMoney = invoice.sendMoney;
  const [editing, setEditing] = useState(!invoice.trxId);
  const [trxId, setTrxId] = useState(invoice.trxId ?? "");
  const [invalid, setInvalid] = useState(false);
  const [qrShown, setQrShown] = useState(true);
  const give = useMutation({
    mutationFn: (value: string) =>
      call(
        api.POST("/api/v1/billing/invoices/{id}/trx-id", {
          params: { path: { id: invoice.id } },
          body: { trxId: value },
        }),
      ),
    meta: { showsOwnErrors: true },
    onSuccess: (updated) => {
      queryClient.setQueryData(invoiceQuery(invoice.id).queryKey, updated);
      billingChanged(queryClient);
      setEditing(false);
    },
  });
  if (!sendMoney) {
    return null;
  }
  const walletCode = sendMoney.wallet as "BKASH" | "NAGAD";
  const wallet = loose(`pay.sendMoney.wallet.${walletCode}`);
  const lower = walletCode === "BKASH" ? "bkash" : "nagad";
  const amount = format.taka(invoice.amount);
  const given = !!invoice.trxId && !editing;
  const error = invalid ? loose("pay.sendMoney.invalid") : give.error ? errorMessages(give.error) : undefined;
  const qrUrl = sendMoneyQrUrl(walletCode);
  return (
    <PayCard
      title={loose("pay.sendMoney.title", { amount, wallet })}
      mark={
        <span
          aria-hidden="true"
          className={cn(
            "flex size-11 flex-none items-center justify-center rounded-xl text-lead font-semibold text-white",
            WALLET_MARK[lower],
          )}
        >
          {loose(`pay.letter.${lower}`)}
        </span>
      }
    >
      <ol>
        <Step mark={{ number: format.number(1) }} title={loose("pay.sendMoney.step1", { amount, wallet })}>
          <div className="mt-3 flex flex-col gap-4 rounded-xl bg-background p-3.5 sm:flex-row sm:items-center sm:p-4">
            <div className="flex min-w-0 flex-1 flex-col gap-1.5">
              <span className="text-sm text-muted-foreground">{loose("pay.invoice.number", { wallet })}</span>
              <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-start sm:gap-3">
                <span className="text-title font-bold tracking-wide whitespace-nowrap tabular-nums sm:text-display">
                  {spaced(sendMoney.number)}
                </span>
                <CopyButton value={sendMoney.number} />
              </div>
            </div>
            {sendMoney.qr && qrShown && (
              <figure className="flex items-center gap-3.5 sm:order-first">
                <a
                  href={qrUrl}
                  target="_blank"
                  rel="noopener"
                  aria-label={loose("pay.invoice.bigQr")}
                  className="flex-none rounded-xl border bg-white p-1.5"
                >
                  <img
                    src={qrUrl}
                    alt={loose("pay.sendMoney.qrAlt", { wallet })}
                    className="h-auto max-h-72 w-28 object-contain sm:w-44"
                    onError={() => setQrShown(false)}
                  />
                </a>
                <figcaption className="text-sm text-muted-foreground sm:hidden">
                  {loose("pay.sendMoney.scan", { wallet })}
                </figcaption>
              </figure>
            )}
          </div>
          {sendMoney.qr && qrShown && (
            <p className="mt-2 hidden text-sm text-muted-foreground sm:block">
              {loose("pay.sendMoney.scan", { wallet })}
            </p>
          )}
        </Step>
        <ReferenceStep number={invoice.number} mark={{ number: format.number(2) }} />
        <Step mark={given ? "done" : { number: format.number(3) }} title={loose("pay.sendMoney.step2")}>
          {given ? (
            <div className="mt-2 flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-accent px-3.5 py-2.5 text-body text-accent-foreground">
              <p role="status" className="min-w-0 break-words">
                {loose("pay.sendMoney.given", { trxId: invoice.trxId })}
              </p>
              {owner && (
                <button
                  type="button"
                  className="min-h-10 cursor-pointer rounded-[10px] px-2 text-sm font-semibold text-primary underline"
                  onClick={() => setEditing(true)}
                >
                  {loose("pay.sendMoney.change")}
                </button>
              )}
            </div>
          ) : owner ? (
            <form
              noValidate
              className="mt-2 flex flex-col gap-1.5"
              onSubmit={(event) => {
                event.preventDefault();
                const value = trxId.replace(/\s/g, "").toUpperCase();
                const bad = !TRX_ID.test(value);
                setInvalid(bad);
                if (!bad) {
                  give.mutate(value);
                }
              }}
            >
              <Label htmlFor={fieldId} className="text-sm font-semibold">
                {loose("pay.invoice.trxIdLabel", { wallet })}
              </Label>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <Input
                  id={fieldId}
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                  maxLength={40}
                  placeholder={loose("pay.invoice.example")}
                  value={trxId}
                  aria-invalid={error ? true : undefined}
                  aria-describedby={error ? `${fieldId}-error` : undefined}
                  onChange={(event) => setTrxId(event.target.value)}
                  className="rounded-xl text-lead tracking-wide sm:flex-1"
                />
                <Button type="submit" disabled={give.isPending} className="h-12 rounded-xl px-5 font-semibold md:h-11">
                  {loose("pay.sendMoney.send")}
                </Button>
              </div>
              {error && (
                <p id={`${fieldId}-error`} className="text-sm text-destructive">
                  {error}
                </p>
              )}
            </form>
          ) : (
            <p className="text-sm text-muted-foreground">{loose("pay.sendMoney.step2Hint", { wallet })}</p>
          )}
        </Step>
        <Step mark="ours" title={t("billing.step3")}>
          <p className="text-sm text-muted-foreground">{t("billing.step3Hint")}</p>
        </Step>
      </ol>
    </PayCard>
  );
}

/** Paying by bank transfer: the account, the reference, then we turn the plan on. */
function BankTransferCard({ invoice, online }: { invoice: Invoice; online: boolean }) {
  const { t } = useTranslation();
  const loose = useLooseT();
  const format = useFormat();
  const amount = format.taka(invoice.amount);
  if (!invoice.bankTransfer) {
    return null;
  }
  return (
    <PayCard
      title={t("billing.transferTitle", { amount })}
      mark={
        <span
          aria-hidden="true"
          className="flex size-11 flex-none items-center justify-center rounded-xl bg-accent text-accent-foreground"
        >
          <Landmark className="size-5" />
        </span>
      }
    >
      <ol>
        <Step mark={{ number: format.number(1) }} title={t("billing.step1", { amount })}>
          <div className="mt-3 flex flex-col gap-1.5 rounded-xl bg-background p-3.5 sm:p-4">
            <span className="text-sm text-muted-foreground">{loose("pay.invoice.account")}</span>
            <div className="flex items-start justify-between gap-2.5">
              <p className="min-w-0 text-body leading-relaxed font-semibold break-words whitespace-pre-wrap">
                {invoice.bankTransfer}
              </p>
              <CopyButton value={invoice.bankTransfer} />
            </div>
          </div>
        </Step>
        <ReferenceStep number={invoice.number} mark={{ number: format.number(2) }} />
        <Step mark="ours" title={t("billing.step3")}>
          <p className="text-sm text-muted-foreground">{t("billing.step3Hint")}</p>
        </Step>
      </ol>
      {online && (
        <p className="mt-5 rounded-xl bg-accent px-3.5 py-3 text-body text-accent-foreground">
          {t("billing.payOnlineInstead")}
        </p>
      )}
    </PayCard>
  );
}

/** One invoice, as a receipt: emails link here. While a bank transfer or Send Money is awaited, it says how to pay. */
export function InvoicePage() {
  const { t } = useTranslation();
  const loose = useLooseT();
  const format = useFormat();
  const planName = usePlanName();
  const business = useBusiness();
  const { invoiceId } = route.useParams();
  const { data: invoice } = useQuery(invoiceQuery(invoiceId));
  const { data: plans } = useQuery(plansQuery);
  const owner = hasRole(business, "OWNER");
  // Only the owner pays, and only the owner is told which ways the server takes.
  const { data: options } = useQuery({ ...payOptionsQuery, enabled: owner, meta: { optional: true } });
  const back = (
    <Link
      to="/billing"
      className="-ml-1 flex min-h-11 w-fit items-center gap-1 font-semibold text-primary no-underline"
    >
      <ChevronLeft aria-hidden="true" className="size-5" />
      {t("billing.title")}
    </Link>
  );
  if (!invoice) {
    return back;
  }
  const plan = plans?.find((one) => one.code === invoice.planCode);
  const name = plan ? planName(plan) : invoice.planCode;
  const paid = invoice.status === "PAID";
  const open = invoice.status === "OPEN";
  const paying = open && !!(invoice.bankTransfer || invoice.sendMoney);
  const how = t(`billing.how.${invoice.payBy}` as "billing.how.SSLCOMMERZ");
  const what = t(`billing.what.${invoice.kind}` as "billing.what.SUBSCRIPTION", {
    plan: name,
    months: format.number(invoice.months),
  });
  const rows: [string, string][] = [
    [t("billing.business"), business.name],
    [t("billing.plan"), what],
  ];
  if (invoice.periodStart && invoice.periodEnd) {
    rows.push([
      t("billing.period"),
      t("billing.periodRange", { from: format.date(invoice.periodStart), to: format.date(invoice.periodEnd) }),
    ]);
  }
  if (invoice.trxId && !open) {
    rows.push([loose("pay.sendMoney.trxId"), invoice.trxId]);
  }
  if (invoice.vatAmount > 0) {
    rows.push([t("billing.vat"), format.taka(invoice.vatAmount)]);
  }
  return (
    <div className={cn("flex w-full flex-col gap-4 sm:gap-5", paying ? "max-w-5xl" : "max-w-2xl")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        {back}
        <Button asChild variant="outline" className="h-11 rounded-xl px-3.5 font-semibold">
          <a href={invoicePrintUrl(invoice.id)} target="_blank" rel="noopener">
            <Printer aria-hidden="true" />
            {t("billing.printOrPdf")}
          </a>
        </Button>
      </div>

      <div className={cn("grid gap-4 sm:gap-5", paying && "xl:grid-cols-[minmax(0,1fr)_340px] xl:items-start")}>
        <article
          aria-labelledby="invoice-number"
          className={cn(CARD, "p-5 sm:p-6", paying && "xl:col-start-2 xl:row-start-1")}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-meta text-muted-foreground">{loose("pay.invoice.label")}</p>
              <h1 id="invoice-number" className="text-heading font-semibold tracking-wide">
                {invoice.number}
              </h1>
            </div>
            <span
              className={cn(
                "flex flex-none items-center gap-1.5 rounded-full px-3 py-0.5 text-meta font-semibold",
                paid
                  ? "bg-accent text-accent-foreground"
                  : open
                    ? "bg-warning text-warning-foreground"
                    : "bg-muted text-muted-foreground",
              )}
            >
              {paid ? (
                <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />
              ) : (
                open && <span aria-hidden="true" className="size-1.5 rounded-full bg-[#D97A1C]" />
              )}
              {t(`billing.invoiceStatus.${invoice.status}` as "billing.invoiceStatus.PAID")}
            </span>
          </div>
          <p className="mt-4 text-display-lg leading-tight font-bold sm:text-figure">{format.taka(invoice.amount)}</p>
          <p className="text-sm text-muted-foreground">
            {paid && invoice.paidAt
              ? t("billing.paidOn", { date: format.date(invoice.paidAt), how })
              : `${t("billing.openSince", { date: format.date(invoice.createdAt) })} · ${how}`}
          </p>
          <dl className="mt-4 border-t pt-1 text-body">
            {rows.map(([label, value]) => (
              <div key={label} className="flex justify-between gap-3 border-b border-muted py-2.5">
                <dt className="text-muted-foreground">{label}</dt>
                <dd className="text-right font-semibold break-words">{value}</dd>
              </div>
            ))}
            <div className="flex justify-between gap-3 pt-3 text-lead font-semibold">
              <dt>{t("billing.totalWithVat")}</dt>
              <dd>{format.taka(invoice.amount)}</dd>
            </div>
          </dl>
        </article>

        {paying && (
          <div className="xl:col-start-1 xl:row-start-1">
            {invoice.sendMoney ? (
              <SendMoneyCard invoice={invoice} owner={owner} />
            ) : (
              <BankTransferCard invoice={invoice} online={!!options?.online} />
            )}
          </div>
        )}
        {open && !paying && (
          <p
            role="status"
            className="rounded-xl bg-warning px-3.5 py-3 text-body font-semibold text-warning-foreground"
          >
            {t("billing.gatewayNotDone")}
          </p>
        )}
      </div>
    </div>
  );
}
