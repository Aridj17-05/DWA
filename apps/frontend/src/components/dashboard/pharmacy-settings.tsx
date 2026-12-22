"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { useState } from "react";
import { Loader2, LocateFixed, Settings, X } from "lucide-react";
import { apiErrorKey, isAuthError, updatePharmacy, type GeoPoint, type OwnedPharmacy } from "@/lib/api";
import { useT } from "@/lib/locale";
import { AuthField } from "../auth-field";

const HOURS = /^(closed|\d{2}:\d{2}-\d{2}:\d{2})$/i;
const PHONE = /^\+?[\d\s.\-()]{6,30}$/;

/*
 * FR-56: the owner edits their pharmacy's public details (PATCH /pharmacies/:id).
 * Wilaya and commune are fixed at sign-up. On success the session is reloaded,
 * so the rail, the board and the public page show the new details.
 */
export function PharmacySettings({ pharmacy, onSaved, light = false }: { pharmacy: OwnedPharmacy; onSaved: () => void; light?: boolean }) {
  const { t } = useT();
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger
        className={
          light
            ? "inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-sm text-muted ring-1 ring-line hover:text-ink"
            : "mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-dusk-muted hover:text-dusk-ink"
        }
      >
        <Settings className="size-3.5" aria-hidden /> {t("settings.button")}
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="cmd-overlay fixed inset-0 z-50 bg-ink/30 backdrop-blur-[2px]" />
        <Dialog.Content className="cmd-panel surface fixed top-[6vh] left-1/2 z-50 max-h-[88vh] w-[min(560px,calc(100vw-2rem))] -translate-x-1/2 overflow-y-auto rounded-card p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Dialog.Title className="font-display text-xl font-semibold">{t("settings.title")}</Dialog.Title>
              <Dialog.Description className="mt-1 text-sm text-muted">{t("settings.desc", { commune: pharmacy.commune, wilaya: pharmacy.wilaya })}</Dialog.Description>
            </div>
            <Dialog.Close aria-label={t("common.close")} className="grid size-8 shrink-0 place-items-center rounded-lg text-muted hover:bg-paper hover:text-ink">
              <X className="size-4" />
            </Dialog.Close>
          </div>
          {/* Mounted only while open, so each opening starts from the saved details. */}
          {open && (
            <SettingsForm
              pharmacy={pharmacy}
              onSaved={() => {
                onSaved();
                setOpen(false);
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function SettingsForm({ pharmacy, onSaved }: { pharmacy: OwnedPharmacy; onSaved: () => void }) {
  const { t } = useT();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [location, setLocation] = useState<GeoPoint | null>(pharmacy.location);
  const [locating, setLocating] = useState(false);
  const hours = pharmacy.opening_hours ?? {};

  const locate = () => {
    if (!("geolocation" in navigator)) return setError(t("settings.locateFailed"));
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocation({ lat: Math.round(pos.coords.latitude * 1e6) / 1e6, lng: Math.round(pos.coords.longitude * 1e6) / 1e6 });
        setLocating(false);
      },
      () => {
        setLocating(false);
        setError(t("settings.locateFailed"));
      },
      { timeout: 8000 },
    );
  };

  return (
    <form
      noValidate
      className="mt-5 space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        if (pending) return;
        const d = new FormData(e.currentTarget);
        const get = (k: string) => String(d.get(k) ?? "").trim();
        const opening = { mon_fri: get("mon_fri").toLowerCase(), sat: get("sat").toLowerCase(), sun: get("sun").toLowerCase() };
        if (get("name").length < 2) return setError(t("signup.pharmacyError"));
        if (get("address").length < 3) return setError(t("settings.addressError"));
        if (get("phone") && !PHONE.test(get("phone"))) return setError(t("common.phoneError"));
        if (!Object.values(opening).every((h) => HOURS.test(h))) return setError(t("signup.hoursError"));
        setError(null);
        setPending(true);
        try {
          // Per-day keys from an older entry are replaced by the three the form shows.
          await updatePharmacy(pharmacy.id, {
            name: get("name"),
            address: get("address"),
            phone: get("phone") || null,
            location,
            opening_hours: opening,
          });
        } catch (err) {
          setPending(false);
          if (isAuthError(err)) return setError(t("settings.signedOut"));
          const code = apiErrorKey(err);
          return setError(
            code === "validation_failed" ? t("settings.invalid") : t(code === "network_error" ? "common.networkError" : "common.genericError"),
          );
        }
        setPending(false);
        onSaved();
      }}
    >
      <AuthField label={t("signup.pharmacy")} name="name" autoComplete="organization" defaultValue={pharmacy.name} maxLength={120} />
      <AuthField label={t("signup.address")} name="address" autoComplete="street-address" defaultValue={pharmacy.address} maxLength={250} />
      <AuthField label={t("signup.pharmacyPhone")} dir="ltr" name="phone" type="tel" defaultValue={pharmacy.phone ?? ""} placeholder="+213 23 70 38 91" />
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={locate} className="inline-flex h-10 items-center gap-2 rounded-xl px-3 text-sm font-medium ring-1 ring-line hover:bg-paper">
            {locating ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <LocateFixed className="size-4" aria-hidden />}
            {location ? t("signup.located", { lat: location.lat, lng: location.lng }) : t("signup.locate")}
          </button>
          {location && (
            <button type="button" onClick={() => setLocation(null)} className="h-10 rounded-xl px-3 text-sm text-muted hover:text-ink">
              {t("settings.removeLocation")}
            </button>
          )}
        </div>
        <p className="mt-1 text-xs text-muted">{t("signup.locateHint")}</p>
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        <AuthField label={t("signup.monFri")} name="mon_fri" dir="ltr" defaultValue={hours.mon_fri ?? hours.mon ?? "08:00-20:00"} />
        <AuthField label={t("signup.sat")} name="sat" dir="ltr" defaultValue={hours.sat ?? "closed"} />
        <AuthField label={t("signup.sun")} name="sun" dir="ltr" defaultValue={hours.sun ?? "closed"} />
      </div>
      <p className="text-xs text-muted">{t("signup.hoursHint")}</p>
      {error && (
        <p role="alert" className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex justify-end gap-2 pt-2">
        <Dialog.Close className="h-10 rounded-xl px-4 text-sm text-muted ring-1 ring-line hover:text-ink">{t("common.cancel")}</Dialog.Close>
        <button type="submit" disabled={pending} className="inline-flex h-10 items-center gap-2 rounded-xl bg-green px-4 text-sm font-medium text-white hover:bg-green-700 disabled:opacity-70">
          {pending && <Loader2 className="size-4 animate-spin" aria-hidden />}
          {t("settings.save")}
        </button>
      </div>
    </form>
  );
}
