"use client";
import { useState } from "react";
import { notificationsApi } from "@/lib/api/notifications";
import { useAsync, toApiError } from "@/hooks/use-async";
import { ErrorState, LoadingRows } from "@/components/states";
import { RULE_HINT, RULE_LABEL } from "./labels";
import { RULE_TYPES, type NotificationRule, type NotificationRulePatch } from "@/types/notifications";
import type { ApiError } from "@/lib/api/problem";

function RuleRow({ petId, rule }: { petId: string; rule: NotificationRule }) {
  const [enabled, setEnabled] = useState(rule.enabled);
  const [push, setPush] = useState(rule.push);
  const [email, setEmail] = useState(rule.email);
  const [param, setParam] = useState(String((rule.type === "low_battery" ? rule.threshold : rule.delaySeconds) ?? (rule.type === "low_battery" ? 20 : 0)));
  const [cooldown, setCooldown] = useState(String(rule.cooldownSeconds ?? 0));
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<ApiError | string | null>(null);

  const [min, max, unit] = rule.type === "low_battery" ? [1, 95, "%"] : [0, 600, "s"];
  const hasParam = rule.type !== "back_online";
  const inRange = (v: string, a: number, b: number) => v !== "" && Number.isInteger(Number(v)) && Number(v) >= a && Number(v) <= b;
  const valid = (!hasParam || inRange(param, min, max)) && inRange(cooldown, 0, 86400);

  async function save() {
    setBusy(true); setError(null); setSaved(false);
    const body: NotificationRulePatch = { enabled, push, email, cooldownSeconds: Number(cooldown) };
    if (rule.type === "low_battery") body.threshold = Number(param);
    if (rule.type === "offline") body.delaySeconds = Number(param);
    try { await notificationsApi.updateRule(petId, rule.type, body); setSaved(true); }
    catch (e) { const a = toApiError(e); setError(a.code === "PUSH_NOT_CONFIGURED" ? "El servidor no tiene Web Push configurado." : a.code === "EMAIL_NOT_CONFIGURED" ? "El servidor no tiene correo SMTP configurado." : a.detail); }
    finally { setBusy(false); }
  }
  const id = `${petId}-${rule.type}`;
  return (
    <div className="rule" role="group" aria-label={RULE_LABEL[rule.type]}>
      <div className="stack" style={{ gap: ".25rem" }}>
        <h3>{RULE_LABEL[rule.type]}</h3><p className="muted">{RULE_HINT[rule.type]}</p>
      </div>
      <div className="rule-controls">
        <label className="check"><input type="checkbox" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} /> Activa</label>
        <label className="check"><input type="checkbox" checked={push} onChange={(e) => setPush(e.target.checked)} /> Push</label>
        <label className="check"><input type="checkbox" checked={email} onChange={(e) => setEmail(e.target.checked)} /> Email</label>
        {hasParam && <div className="field"><label htmlFor={`${id}-p`}>{rule.type === "low_battery" ? `Umbral (${min}-${max}%)` : `Demora (${min}-${max} s)`}</label>
          <input id={`${id}-p`} type="number" inputMode="numeric" min={min} max={max} value={param} onChange={(e) => setParam(e.target.value)} aria-invalid={!inRange(param, min, max)} /><span className="muted">{unit === "%" ? "de batería" : "segundos"}</span></div>}
        <div className="field"><label htmlFor={`${id}-c`}>Espera entre avisos (0-86400 s)</label>
          <input id={`${id}-c`} type="number" inputMode="numeric" min={0} max={86400} value={cooldown} onChange={(e) => setCooldown(e.target.value)} aria-invalid={!inRange(cooldown, 0, 86400)} /></div>
        <button className="btn small" disabled={busy || !valid} onClick={save}>{busy ? "Guardando" : "Guardar"}</button>
      </div>
      {error && <p className="banner error" role="alert">{typeof error === "string" ? error : error.detail}</p>}
      {saved && <p className="muted" role="status">Guardado.</p>}
    </div>
  );
}

export function RulesPanel({ petId }: { petId: string }) {
  const rules = useAsync(() => notificationsApi.getRules(petId), [petId]);
  const list = RULE_TYPES.map((t) => rules.data?.find((r) => r.type === t)).filter((r): r is NotificationRule => !!r);
  return (
    <section className="stack" aria-label="Reglas de alertas">
      <h2>Reglas de alertas</h2>
      {rules.loading && !rules.data && <LoadingRows />}
      {rules.error && <ErrorState error={rules.error} onRetry={rules.reload} />}
      {rules.data && list.length === 0 && <p className="muted">Esta mascota todavía no tiene reglas.</p>}
      {list.map((r) => <RuleRow key={petId + r.type} petId={petId} rule={r} />)}
    </section>
  );
}
