import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { api, call } from "@/api/client";
import { uploadImage } from "@/api/uploads";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { useFormat } from "@/lib/format";
import { cn } from "@/lib/utils";
import { type Product, productChanged } from "./api";

const MAX_IMAGES = 8;

type Image = Product["images"][number];

/** A large photo with the others under it. The first is the main one, shown in lists. */
export function ProductImages({ product, canEdit }: { product: Product; canEdit: boolean }) {
  const { t } = useTranslation();
  const format = useFormat();
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [openId, setOpenId] = useState<string>();
  const [shownId, setShownId] = useState<string>();
  const add = useMutation({
    mutationFn: async (files: File[]) => {
      let latest: Product | undefined;
      // One at a time, in the order chosen.
      for (const file of files) {
        const uploaded = await uploadImage(file);
        latest = await call(
          api.POST("/api/v1/products/{id}/images", {
            params: { path: { id: product.id } },
            body: { fileId: uploaded.id },
          }),
        );
      }
      return latest;
    },
    onSuccess: (updated) => {
      if (updated) {
        productChanged(queryClient, updated);
      }
    },
    // Some may have gone in before one was refused.
    onError: () => void queryClient.invalidateQueries({ queryKey: ["product", product.id] }),
  });
  const open = product.images.find((image) => image.id === openId);
  if (!canEdit && product.images.length === 0) {
    return null;
  }
  // The one looked at, or the main one when that one has gone.
  const shown = product.images.find((image) => image.id === shownId) ?? product.images[0];
  const shownNumber = format.number(shown ? product.images.indexOf(shown) + 1 : 1);
  const canAdd = canEdit && product.images.length < MAX_IMAGES;
  const chooseFiles = () => input.current?.click();
  return (
    <section
      aria-labelledby="photos"
      className="flex min-w-0 flex-[4_1_300px] flex-col gap-3 rounded-[14px] border bg-card p-4 md:px-5 md:py-4.5"
    >
      <div className="flex items-baseline justify-between gap-3">
        <h2 id="photos" className="text-heading font-semibold">
          {t("products.images.title")}
        </h2>
        <p className="text-sm text-muted-foreground">
          {t("products.images.count", { count: format.number(product.images.length), max: format.number(MAX_IMAGES) })}
        </p>
      </div>
      {canAdd && (
        <input
          ref={input}
          type="file"
          multiple
          accept="image/jpeg,image/png,image/webp"
          aria-label={t("products.images.add")}
          className="sr-only"
          tabIndex={-1}
          onChange={(event) => {
            const files = [...(event.target.files ?? [])].slice(0, MAX_IMAGES - product.images.length);
            if (files.length > 0) {
              add.mutate(files);
            }
            event.target.value = "";
          }}
        />
      )}
      {!shown && canAdd && (
        <button
          type="button"
          disabled={add.isPending}
          onClick={chooseFiles}
          className="flex h-55 cursor-pointer flex-col items-center justify-center gap-1.5 rounded-xl border-[1.5px] border-dashed border-primary bg-card font-semibold text-primary hover:bg-accent md:h-60"
        >
          <Plus aria-hidden="true" className="size-6" strokeWidth={2.5} />
          {t("products.images.add")}
        </button>
      )}
      {shown &&
        (canEdit ? (
          <button
            type="button"
            className="cursor-pointer overflow-hidden rounded-xl border"
            onClick={() => setOpenId(shown.id)}
          >
            <span className="sr-only">{t("products.images.open", { number: shownNumber })}</span>
            <img src={shown.large} alt="" className="h-55 w-full object-cover md:h-60" />
          </button>
        ) : (
          <img
            src={shown.large}
            alt={t("products.images.alt", { number: shownNumber, name: product.name })}
            className="h-55 w-full rounded-xl border object-cover md:h-60"
          />
        ))}
      {shown && (
        <div className="grid grid-cols-5 gap-2">
          {product.images.map((image, index) => (
            <button
              key={image.id}
              type="button"
              aria-pressed={image.id === shown.id}
              className={cn(
                "relative cursor-pointer overflow-hidden rounded-[10px] border-2",
                image.id === shown.id ? "border-primary" : "border-border",
              )}
              onClick={() => setShownId(image.id)}
            >
              <span className="sr-only">{t("products.images.show", { number: format.number(index + 1) })}</span>
              <img src={image.small} alt="" loading="lazy" className="aspect-square w-full object-cover" />
              {index === 0 && (
                <span className="absolute inset-x-0 bottom-0 bg-foreground/75 text-center text-meta text-background">
                  {t("products.images.main")}
                </span>
              )}
            </button>
          ))}
          {canAdd && (
            <button
              type="button"
              disabled={add.isPending}
              onClick={chooseFiles}
              className="flex aspect-square cursor-pointer items-center justify-center rounded-[10px] border-[1.5px] border-dashed border-primary bg-card text-primary hover:bg-accent"
            >
              <Plus aria-hidden="true" className="size-5" strokeWidth={2.5} />
              <span className="sr-only">{t("products.images.add")}</span>
            </button>
          )}
        </div>
      )}
      {canEdit && <p className="text-sm text-muted-foreground">{t("products.images.hint")}</p>}
      {open && <ImageDialog product={product} image={open} onClose={() => setOpenId(undefined)} />}
    </section>
  );
}

function ImageDialog({ product, image, onClose }: { product: Product; image: Image; onClose: () => void }) {
  const { t } = useTranslation();
  const queryClient = useQueryClient();
  const index = product.images.findIndex((other) => other.id === image.id);
  const path = { id: product.id, imageId: image.id };
  const applied = (updated: Product) => productChanged(queryClient, updated);
  const reorder = useMutation({
    mutationFn: (ids: string[]) =>
      call(api.PUT("/api/v1/products/{id}/images/order", { params: { path: { id: product.id } }, body: { ids } })),
    onSuccess: applied,
  });
  const showFor = useMutation({
    mutationFn: (variantId: string | undefined) =>
      call(api.PATCH("/api/v1/products/{id}/images/{imageId}", { params: { path }, body: { variantId } })),
    onSuccess: applied,
  });
  const remove = useMutation({
    mutationFn: () => call(api.DELETE("/api/v1/products/{id}/images/{imageId}", { params: { path } })),
    onSuccess: (updated) => {
      applied(updated);
      onClose();
    },
  });
  const ids = product.images.map((other) => other.id);
  const moved = (to: number) => {
    const next = ids.filter((id) => id !== image.id);
    next.splice(to, 0, image.id);
    return next;
  };
  const busy = reorder.isPending || showFor.isPending || remove.isPending;
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-dvh overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t("products.images.dialogTitle")}</DialogTitle>
        </DialogHeader>
        <img src={image.small} alt="" className="mx-auto size-40 rounded-lg object-cover" />
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="image-shown-for" className="text-body leading-normal font-semibold">
            {t("products.images.showFor")}
          </Label>
          <select
            id="image-shown-for"
            className="h-12 w-full rounded-lg border border-input bg-card px-2 md:h-11"
            value={image.variantId ?? ""}
            disabled={busy}
            onChange={(event) => showFor.mutate(event.target.value || undefined)}
          >
            <option value="">{t("products.images.allVariants")}</option>
            {product.variants
              .filter((variant) => variant.label)
              .map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {variant.label}
                </option>
              ))}
          </select>
        </div>
        <div className="flex flex-col gap-2">
          {index > 0 && (
            <Button variant="outline" disabled={busy} onClick={() => reorder.mutate(moved(0))}>
              {t("products.images.makeMain")}
            </Button>
          )}
          <div className="grid grid-cols-2 gap-2">
            <Button variant="outline" disabled={busy || index === 0} onClick={() => reorder.mutate(moved(index - 1))}>
              {t("products.images.earlier")}
            </Button>
            <Button
              variant="outline"
              disabled={busy || index === ids.length - 1}
              onClick={() => reorder.mutate(moved(index + 1))}
            >
              {t("products.images.later")}
            </Button>
          </div>
          <Button variant="destructive" disabled={busy} onClick={() => remove.mutate()}>
            {t("products.images.remove")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
