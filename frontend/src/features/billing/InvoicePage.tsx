import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { getRouteApi, Link } from "@tanstack/react-router";
import { Check, ChevronLeft, Printer } from "lucide-react";
import { type ReactNode, useState } from "react";
import { useTranslation } from "react-i18next";
import { hasRole, useBusiness } from "@/api/business";
import { api, call } from "@/api/client";
import { errorMessages } from "@/api/query";
import { Field } from "@/components/form/Field";
import { Button } from "@/components/ui/button";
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
} from "./api";

const route = getRouteApi("/_app/billing/invoices/$invoiceId");

function Step({
  number,
  done,
  title,
  children,
}: {
  number: string;
  done?: boolean;
  title: string;
  children: ReactNode;
}) {
  return (
    <li className="flex gap-3">
      <span
        className={cn(
          "flex size-7 flex-none items-center justify-center rounded-full font-bold",
          done ? "bg-accent text-accent-foreground" : "bg-ledger text-marigold-text",
        )}
      >
        {number}
      </span>
      <div className="min-w-0 flex-1">
        <p className="font-bold">{title}</p>
        {children}
      </div>
    </li>
  );
}

/** bKash's TrxIDs are 10 letters and digits, Nagad's 8; the server allows 6 to 20. */
const TRX_ID = /^[A-Z0-9]{6,20}$/;

/** A button to copy a value, saying so once copied. */
function CopyButton({ value }: { value: string }) {
  const { t } = useTranslation();
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      className="h-10 flex-none cursor-pointer rounded-[10px] border-[1.5px] border-input bg-card px-3 text-sm font-bold text-primary hover:bg-muted"
      onClick={() => {
        void navigator.clipboard?.writeText(value).then(() => setCopied(true));
      }}
    >
      {copied ? t("billing.copied") : t("billing.copy")}
    </button>
  );
}

/**
 * Paying by Send Money to Chintaless's bKash or Nagad: the number (and its QR code), then the
 * TrxID from the wallet's message, which the admin matches before turning the plan on.
 */
function SendMoneySteps({ invoice, owner }: { invoice: Invoice; owner: boolean }) {
  const { t } = useTranslation();
  const loose = useLooseT();
  const format = useFormat();
  const queryClient = useQueryClient();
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
  const wallet = loose(`pay.sendMoney.wallet.${sendMoney.wallet}`);
  const amount = format.taka(invoice.amount);
  return (
    <section aria-label={loose("pay.sendMoney.title", { amount, wallet })} className="rounded-2xl border bg-card p-5">
      <ol className="flex flex-col gap-4">
        <Step number={format.number(1)} title={loose("pay.sendMoney.step1", { amount, wallet })}>
          <div className="mt-1.5 flex items-center justify-between gap-2.5 rounded-xl bg-background p-3">
            <p className="min-w-0 text-[22px] font-bold tracking-wide break-words">{sendMoney.number}</p>
            <CopyButton value={sendMoney.number} />
          </div>
          {sendMoney.qr && qrShown && (
            <figure className="mt-3 flex flex-col items-start gap-1.5">
              <img
                src={sendMoneyQrUrl(sendMoney.wallet as "BKASH" | "NAGAD")}
                alt={loose("pay.sendMoney.qrAlt", { wallet })}
                className="size-52 rounded-xl border bg-white object-contain p-2"
                onError={() => setQrShown(false)}
              />
              <figcaption className="text-[15px] text-muted-foreground">
                {loose("pay.sendMoney.scan", { wallet })}
              </figcaption>
            </figure>
          )}
        </Step>
        <Step number={format.number(2)} title={t("billing.step2")}>
          <p className="text-[15px] text-muted-foreground">{t("billing.step2Hint", { number: invoice.number })}</p>
        </Step>
        <Step number={format.number(3)} done={!!invoice.trxId && !editing} title={loose("pay.sendMoney.step2")}>
          {invoice.trxId && !editing ? (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2.5 rounded-xl bg-accent p-3 text-[15px] text-accent-foreground">
              <p role="status" className="min-w-0 break-words">
                {loose("pay.sendMoney.given", { trxId: invoice.trxId })}
              </p>
              {owner && (
                <button
                  type="button"
                  className="min-h-10 cursor-pointer rounded-[10px] px-2 text-sm font-bold text-primary underline"
                  onClick={() => setEditing(true)}
                >
                  {loose("pay.sendMoney.change")}
                </button>
              )}
            </div>
          ) : owner ? (
            <form
              noValidate
              className="mt-1.5 flex flex-col gap-2.5"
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
              <Field
                label={loose("pay.sendMoney.trxId")}
                hint={loose("pay.sendMoney.step2Hint", { wallet })}
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={40}
                value={trxId}
                error={invalid ? loose("pay.sendMoney.invalid") : give.error ? errorMessages(give.error) : undefined}
                onChange={(event) => setTrxId(event.target.value)}
              />
              <Button type="submit" disabled={give.isPending} className="h-11.5 self-start rounded-xl px-5 font-bold">
                {loose("pay.sendMoney.send")}
              </Button>
            </form>
          ) : (
            <p className="text-[15px] text-muted-foreground">{loose("pay.sendMoney.step2Hint", { wallet })}</p>
          )}
        </Step>
        <Step number={format.number(4)} done title={t("billing.step3")}>
          <p className="text-[15px] text-muted-foreground">{t("billing.step3Hint")}</p>
        </Step>
      </ol>
    </section>
  );
}

/** One invoice, as a receipt: emails link here. While a bank transfer or Send Money is awaited, it says how to pay. */
export function InvoicePage() {
  const { t } = useTranslation();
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
  const how = t(`billing.how.${invoice.payBy}` as "billing.how.SSLCOMMERZ");
  const what = t(`billing.what.${invoice.kind}` as "billing.what.SUBSCRIPTION", {
    plan: name,
    months: format.number(invoice.months),
  });
  const badge = paid
    ? "bg-accent text-accent-foreground"
    : open
      ? "bg-warning text-warning-foreground"
      : "bg-muted text-muted-foreground";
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
  if (invoice.vatAmount > 0) {
    rows.push([t("billing.vat"), format.taka(invoice.vatAmount)]);
  }
  return (
    <div className="flex w-full max-w-2xl flex-col gap-4">
      {back}
      <article aria-labelledby="invoice-number" className="overflow-hidden rounded-2xl border bg-card">
        <header className="relative flex flex-col gap-2 bg-ledger py-4.5 pr-5 pl-12 text-white">
          <div aria-hidden="true" className="absolute inset-y-0 left-6 w-0.5 bg-marigold" />
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h1 id="invoice-number" className="text-2xl font-bold">
              {invoice.number}
            </h1>
            <span className={cn("flex items-center gap-1.5 rounded-full px-3 py-0.5 text-sm font-bold", badge)}>
              {paid && <Check aria-hidden="true" className="size-3.5" strokeWidth={3} />}
              {t(`billing.invoiceStatus.${invoice.status}` as "billing.invoiceStatus.PAID")}
            </span>
          </div>
          <p className="text-[34px] leading-tight font-bold text-marigold-text">{format.taka(invoice.amount)}</p>
          <p className="text-[15px] text-ledger-text">
            {paid && invoice.paidAt
              ? t("billing.paidOn", { date: format.date(invoice.paidAt), how })
              : `${t("billing.openSince", { date: format.date(invoice.createdAt) })} · ${how}`}
          </p>
        </header>
        <dl className="flex flex-col px-5 pt-2 pb-4 text-[15px]">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-3 border-b border-muted py-2.5">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="text-right font-semibold break-words">{value}</dd>
            </div>
          ))}
          <div className="flex justify-between gap-3 pt-3 text-[19px] font-bold">
            <dt>{t("billing.totalWithVat")}</dt>
            <dd>{format.taka(invoice.amount)}</dd>
          </div>
        </dl>
      </article>

      {open && invoice.bankTransfer && (
        <section
          aria-label={t("billing.transferTitle", { amount: format.taka(invoice.amount) })}
          className="rounded-2xl border bg-card p-5"
        >
          <ol className="flex flex-col gap-4">
            <Step number={format.number(1)} title={t("billing.step1", { amount: format.taka(invoice.amount) })}>
              <div className="mt-1.5 flex items-start justify-between gap-2.5 rounded-xl bg-background p-3 text-[15px] leading-relaxed">
                <p className="min-w-0 whitespace-pre-wrap break-words">{invoice.bankTransfer}</p>
                <CopyButton value={invoice.bankTransfer} />
              </div>
            </Step>
            <Step number={format.number(2)} title={t("billing.step2")}>
              <p className="text-[15px] text-muted-foreground">{t("billing.step2Hint", { number: invoice.number })}</p>
            </Step>
            <Step number={format.number(3)} done title={t("billing.step3")}>
              <p className="text-[15px] text-muted-foreground">{t("billing.step3Hint")}</p>
            </Step>
          </ol>
          {options?.online && (
            <p className="mt-4 rounded-xl bg-accent px-3.5 py-3 text-[15px] text-accent-foreground">
              {t("billing.payOnlineInstead")}
            </p>
          )}
        </section>
      )}
      {open && invoice.sendMoney && <SendMoneySteps invoice={invoice} owner={owner} />}
      {open && !invoice.bankTransfer && !invoice.sendMoney && (
        <p
          role="status"
          className="rounded-xl bg-warning px-3.5 py-3 text-[15px] font-semibold text-warning-foreground"
        >
          {t("billing.gatewayNotDone")}
        </p>
      )}

      <Button asChild variant="outline" className="h-11.5 self-start rounded-xl border-[1.5px] font-bold">
        <a href={invoicePrintUrl(invoice.id)} target="_blank" rel="noopener">
          <Printer aria-hidden="true" />
          {t("billing.printOrPdf")}
        </a>
      </Button>
    </div>
  );
}
